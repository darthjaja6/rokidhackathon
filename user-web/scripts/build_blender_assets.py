#!/usr/bin/env python3
"""
Headless Blender 4.0 CAD & Spatial Diorama Builder for Rokid Bounty (`user-web`).

Usage (downloads CC0 Poly Haven meshes + 1k studio HDRI automatically when --download is passed):
  blender --background --python scripts/build_blender_assets.py -- \
    --polyhaven-dir /tmp/polyhaven-raw \
    --out-dir public/models \
    --download
"""

import argparse
import json
import math
import os
import struct
import sys
import urllib.request
import zlib
import bpy
from mathutils import Euler, Matrix, Vector

POLYHAVEN_HDRI_ID = "blocky_photo_studio"

POLYHAVEN_MODEL_IDS = (
    "bar_chair_round_01",
    "bench_vice_01",
    "caged_hanging_light",
    "Camera_01",
    "cardboard_box_01",
    "CashRegister_01",
    "circuit_board",
    "CoffeeCart_01",
    "dining_chair_02",
    "dining_table",
    "drill_press_01",
    "electric_stove",
    "fish_knife",
    "food_apple_01",
    "industrial_microscope",
    "industrial_pastic_container",
    "industrial_storage_cart",
    "metal_office_desk",
    "metal_tool_chest",
    "pot_enamel_01",
    "steel_frame_shelves_01",
    "tea_set_01",
    "tool_cart",
    "utility_box_01",
    "vintage_electric_kettle",
    "wooden_bowl_01",
    "wooden_cutting_board",
)


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1 :] if "--" in argv else []
    parser = argparse.ArgumentParser(description="Build solid CAD .glb scenes and workstations")
    parser.add_argument("--polyhaven-dir", required=True, help="Directory of Poly Haven glTF assets")
    parser.add_argument("--out-dir", required=True, help="Target directory for exported .glb files")
    parser.add_argument(
        "--download",
        action="store_true",
        help="Download required CC0 Poly Haven glTF geometry and 1k studio HDRI before building",
    )
    return parser.parse_args(argv)


def _fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "RokidBountyBuilder/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def _make_placeholder_png() -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", crc)

    raw = b"\x00\x80\x80\x80\xff"
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack("!IIBBBBB", 1, 1, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


def ensure_polyhaven_assets(ph_dir: str, out_dir: str):
    os.makedirs(ph_dir, exist_ok=True)
    os.makedirs(out_dir, exist_ok=True)

    hdr_dest = os.path.join(out_dir, "studio_env.hdr")
    if not os.path.exists(hdr_dest):
        hdr_meta = json.loads(_fetch_bytes(f"https://api.polyhaven.com/files/{POLYHAVEN_HDRI_ID}").decode())
        hdr_url = hdr_meta["hdri"]["1k"]["hdr"]["url"]
        with open(hdr_dest, "wb") as f:
            f.write(_fetch_bytes(hdr_url))

    placeholder = _make_placeholder_png()
    for asset_id in POLYHAVEN_MODEL_IDS:
        cdir = os.path.join(ph_dir, asset_id)
        gltf_path = os.path.join(cdir, f"{asset_id}_1k.gltf")
        if os.path.exists(gltf_path):
            continue
        os.makedirs(cdir, exist_ok=True)
        info = json.loads(_fetch_bytes(f"https://api.polyhaven.com/files/{asset_id}").decode())
        g1 = info["gltf"]["1k"]["gltf"]
        with open(gltf_path, "wb") as f:
            f.write(_fetch_bytes(g1["url"]))
        for rel, meta in g1.get("include", {}).items():
            dest = os.path.join(cdir, rel)
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as f:
                f.write(_fetch_bytes(meta["url"]) if rel.endswith(".bin") else placeholder)


def srgb_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(hex_str: str, alpha: float = 1.0):
    h = hex_str.lstrip("#")
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def make_mat(
    name: str,
    hex_color: str,
    metallic: float = 0.5,
    roughness: float = 0.35,
    alpha: float = 1.0,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_rgba(hex_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    if emission_hex and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = hex_rgba(emission_hex, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def build_palette():
    return {
        "slate_tile": make_mat("CAD_SlateTile", "#2b384e", metallic=0.20, roughness=0.44),
        "slate_alt": make_mat("CAD_SlateAlt", "#232e42", metallic=0.22, roughness=0.48),
        "grout_dark": make_mat("CAD_GroutDark", "#101622", metallic=0.15, roughness=0.72),
        "wall_panel": make_mat("CAD_WallPanel", "#202b3d", metallic=0.34, roughness=0.45),
        "gunmetal": make_mat("CAD_Gunmetal", "#465873", metallic=0.74, roughness=0.32),
        "carbon": make_mat("CAD_Carbon", "#19212e", metallic=0.28, roughness=0.56),
        "titanium": make_mat("CAD_Titanium", "#9fb2ca", metallic=0.86, roughness=0.25),
        "satin_steel": make_mat("CAD_SatinSteel", "#dfe7f2", metallic=0.90, roughness=0.19),
        "ceramic": make_mat("CAD_Ceramic", "#edf2f8", metallic=0.05, roughness=0.20),
        "kraft_box": make_mat("CAD_KraftBox", "#7f92ab", metallic=0.12, roughness=0.50),
        "fabric_alt": make_mat("CAD_FabricAlt", "#5b6e88", metallic=0.08, roughness=0.62),
        "walnut_wood": make_mat("CAD_WalnutWood", "#4c3626", metallic=0.05, roughness=0.45),
        "apple_red": make_mat("CAD_AppleRed", "#b8292f", metallic=0.04, roughness=0.25),
        "glass": make_mat("CAD_Glass", "#cfe3f7", metallic=0.08, roughness=0.06, alpha=0.34),
        "voltage_led": make_mat(
            "CAD_VoltageLED",
            "#fcee09",
            metallic=0.0,
            roughness=0.15,
            emission_hex="#fcee09",
            emission_strength=2.6,
        ),
        "optic_led": make_mat(
            "CAD_OpticLED",
            "#f1f5f9",
            metallic=0.0,
            roughness=0.15,
            emission_hex="#f1f5f9",
            emission_strength=2.1,
        ),
    }


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return build_palette()


def shade_smooth_obj(obj):
    if obj.type != "MESH" or obj.data is None:
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True
    obj.data.use_auto_smooth = True
    obj.data.auto_smooth_angle = math.radians(42.0)


def add_bevel_modifier(obj, width: float = 0.01, segments: int = 2):
    shade_smooth_obj(obj)
    bev = obj.modifiers.new(name="CADBevel", type="BEVEL")
    bev.width = width
    bev.segments = segments
    bev.limit_method = "ANGLE"
    bev.angle_limit = math.radians(32.0)
    bev.miter_outer = "MITER_ARC"
    bev.harden_normals = True
    wn = obj.modifiers.new(name="CADWeightedNormal", type="WEIGHTED_NORMAL")
    wn.keep_sharp = True


def add_box(
    name: str,
    size: tuple[float, float, float],
    loc: tuple[float, float, float],
    mat,
    bevel: float = 0.01,
    segs: int = 2,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size[0], size[1], size[2])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if bevel > 0:
        add_bevel_modifier(obj, width=min(bevel, min(size) * 0.28), segments=segs)
    return obj


def add_cyl(
    name: str,
    radius: float,
    depth: float,
    loc: tuple[float, float, float],
    mat,
    verts: int = 28,
    bevel: float = 0.005,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if bevel > 0:
        add_bevel_modifier(obj, width=min(bevel, radius * 0.25, depth * 0.25), segments=2)
    else:
        shade_smooth_obj(obj)
    return obj


def boolean_cut(target_obj, cutter_size, cutter_loc, cutter_rot=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=cutter_loc, rotation=cutter_rot)
    cutter = bpy.context.active_object
    cutter.name = "_bool_cutter"
    cutter.scale = cutter_size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    mod = target_obj.modifiers.new(name="CADCut", type="BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.solver = "EXACT"
    mod.object = cutter

    bpy.context.view_layer.objects.active = target_obj
    while target_obj.modifiers.find(mod.name) > 0:
        bpy.ops.object.modifier_move_up(modifier=mod.name)
    bpy.ops.object.modifier_apply(modifier=mod.name)

    bpy.data.objects.remove(cutter, do_unlink=True)


def add_curve_tube(
    name: str,
    points: list[tuple[float, float, float]],
    radius: float,
    mat,
    bevel_res: int = 4,
):
    curve_data = bpy.data.curves.new(name=f"{name}_curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.resolution_u = 14
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = bevel_res
    curve_data.fill_mode = "FULL"

    spline = curve_data.splines.new("NURBS")
    spline.points.add(len(points) - 1)
    for i, (x, y, z) in enumerate(points):
        spline.points[i].co = (x, y, z, 1.0)
    spline.use_endpoint_u = True

    curve_obj = bpy.data.objects.new(name, curve_data)
    bpy.context.collection.objects.link(curve_obj)
    bpy.ops.object.select_all(action="DESELECT")
    curve_obj.select_set(True)
    bpy.context.view_layer.objects.active = curve_obj
    bpy.ops.object.convert(target="MESH")
    mesh_obj = bpy.context.active_object
    mesh_obj.data.materials.clear()
    mesh_obj.data.materials.append(mat)
    shade_smooth_obj(mesh_obj)
    return mesh_obj


def import_polyhaven(
    ph_dir: str,
    asset_id: str,
    pal: dict,
    target_size: tuple[float, float, float] | None = None,
    uniform_height: float | None = None,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot_z_deg: float = 0.0,
    max_verts_total: int = 5500,
    default_mat_key: str = "titanium",
):
    gpath = os.path.join(ph_dir, asset_id, f"{asset_id}_1k.gltf")
    if not os.path.exists(gpath):
        raise FileNotFoundError(f"Missing Poly Haven asset: {gpath}")

    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=gpath)
    added = [o for o in bpy.data.objects if o not in before]

    meshes = []
    to_remove = []
    for o in added:
        if o.type == "MESH":
            if "icosphere" in o.name.lower():
                to_remove.append(o)
            else:
                meshes.append(o)
        else:
            to_remove.append(o)

    # Bake world transforms onto mesh objects before unparenting
    bpy.context.view_layer.update()
    for m in meshes:
        mw = m.matrix_world.copy()
        m.parent = None
        m.matrix_world = mw

    for rem in to_remove:
        if rem.name in bpy.data.objects:
            bpy.data.objects.remove(rem, do_unlink=True)

    if not meshes:
        return []

    # Compute combined world bounding box
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    total_verts = 0
    for m in meshes:
        total_verts += len(m.data.vertices)
        for c in m.bound_box:
            wc = m.matrix_world @ Vector(c)
            mins.x = min(mins.x, wc.x)
            mins.y = min(mins.y, wc.y)
            mins.z = min(mins.z, wc.z)
            maxs.x = max(maxs.x, wc.x)
            maxs.y = max(maxs.y, wc.y)
            maxs.z = max(maxs.z, wc.z)

    dims = maxs - mins
    cx = (mins.x + maxs.x) * 0.5
    cy = (mins.y + maxs.y) * 0.5
    z0 = mins.z

    if target_size is not None:
        sx = target_size[0] / max(dims.x, 1e-4)
        sy = target_size[1] / max(dims.y, 1e-4)
        sz = target_size[2] / max(dims.z, 1e-4)
    elif uniform_height is not None:
        s = uniform_height / max(dims.z, 1e-4)
        sx = sy = sz = s
    else:
        sx = sy = sz = 1.0

    decimate_ratio = min(1.0, max_verts_total / max(total_verts, 1))
    rot_mat = Euler((0.0, 0.0, math.radians(rot_z_deg)), "XYZ").to_matrix().to_4x4()
    scale_mat = Matrix.Diagonal((sx, sy, sz, 1.0))
    recenter_mat = Matrix.Translation((-cx, -cy, -z0))
    place_mat = Matrix.Translation(loc)
    xform = place_mat @ rot_mat @ scale_mat @ recenter_mat

    for m in meshes:
        m.matrix_world = xform @ m.matrix_world
        bpy.ops.object.select_all(action="DESELECT")
        m.select_set(True)
        bpy.context.view_layer.objects.active = m
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

        if decimate_ratio < 0.88 and len(m.data.vertices) > 500:
            dec = m.modifiers.new(name="CADDecimate", type="DECIMATE")
            dec.ratio = max(0.12, decimate_ratio)
            bpy.ops.object.modifier_apply(modifier=dec.name)

        lname = m.name.lower()
        chosen = pal[default_mat_key]
        if default_mat_key in ("walnut_wood", "apple_red"):
            chosen = pal[default_mat_key]
        elif "knife" in asset_id and "handle" in lname:
            chosen = pal["carbon"]
        elif any(k in lname for k in ("mug", "cup", "plate", "saucer", "tea")):
            chosen = pal["ceramic"]
        elif any(k in lname for k in ("cable", "strap", "belt", "plug", "cloth")):
            chosen = pal["carbon"]
        elif any(k in lname for k in ("handle", "dial", "hinge", "bit", "clamp", "bar", "lock", "grid")):
            chosen = pal["satin_steel"]
        elif any(k in lname for k in ("drawer", "chest", "cart", "frame", "desk")):
            chosen = pal["gunmetal"]
        elif "button_a" in lname:
            chosen = pal["voltage_led"]
        elif "box" in lname and "utility" not in lname:
            chosen = pal["kraft_box"]

        m.data.materials.clear()
        m.data.materials.append(chosen)
        shade_smooth_obj(m)

    return meshes


def export_glb(out_dir: str, filename: str):
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_texcoords=False,
        export_normals=True,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    sz_kb = os.path.getsize(out_path) / 1024.0
    print(f"Exported {filename:26s} -> {sz_kb:7.1f} KB")


# ─────────────────────────────────────────────────────────────────────────────
# 1. Architectural Cutaway Room Shells
# ─────────────────────────────────────────────────────────────────────────────
def build_room_shell(pal: dict, ph_dir: str, w: float, d: float, wall_h: float, expanded: bool):
    # Plinth base with recessed dark reveal
    add_box("PlinthSub", (w - 0.14, d - 0.14, 0.14), (0, 0, -0.17), pal["grout_dark"], bevel=0.015)
    add_box("PlinthMain", (w, d, 0.10), (0, 0, -0.05), pal["gunmetal"], bevel=0.016)

    # Beveled slate floor tile grid (Z top at 0.0)
    tile_step = 1.0 if expanded else 0.96
    nx = max(3, int(round((w - 0.24) / tile_step)))
    ny = max(3, int(round((d - 0.24) / tile_step)))
    tw = (w - 0.24) / nx
    td = (d - 0.24) / ny
    add_box("TileGroutBed", (w - 0.18, d - 0.18, 0.02), (0, 0, -0.006), pal["grout_dark"], bevel=0.003)
    for ix in range(nx):
        for iy in range(ny):
            tx = -((w - 0.24) * 0.5) + (ix + 0.5) * tw
            ty = -((d - 0.24) * 0.5) + (iy + 0.5) * td
            m = pal["slate_tile"] if (ix + iy) % 2 == 0 else pal["slate_alt"]
            add_box(
                f"FloorTile_{ix}_{iy}",
                (tw - 0.022, td - 0.022, 0.022),
                (tx, ty, 0.004),
                m,
                bevel=0.005,
                segs=1,
            )

    # Back cutaway wall (+Y in Blender -> -Z back in Three.js)
    wt = 0.11
    by = d * 0.5 - wt * 0.5
    add_box("BackWallCore", (w, wt, wall_h), (0, by, wall_h * 0.5), pal["wall_panel"], bevel=0.012)
    add_box("BackBaseboard", (w, wt + 0.03, 0.12), (0, by - 0.015, 0.06), pal["gunmetal"], bevel=0.008)
    add_box("BackCoping", (w + 0.02, wt + 0.04, 0.06), (0, by, wall_h + 0.03), pal["titanium"], bevel=0.008)

    # Architectural mullions & recessed feature panels on back wall
    num_bays = 5 if expanded else 3
    bay_w = (w - 0.3) / num_bays
    for b in range(num_bays + 1):
        mx = -(w - 0.3) * 0.5 + b * bay_w
        add_box(
            f"BackMullion_{b}",
            (0.06, 0.05, wall_h - 0.14),
            (mx, by - wt * 0.5 - 0.02, wall_h * 0.5),
            pal["gunmetal"],
            bevel=0.006,
        )
    for b in range(num_bays):
        px = -(w - 0.3) * 0.5 + (b + 0.5) * bay_w
        add_box(
            f"BackAcousticPanel_{b}",
            (bay_w - 0.14, 0.024, wall_h * 0.56),
            (px, by - wt * 0.5 - 0.008, wall_h * 0.55),
            pal["slate_tile"],
            bevel=0.006,
        )

    # Left cutaway wall (-X in Blender -> -X in Three.js, 68% depth for clean three-quarter view)
    side_len = d * 0.68
    sx = -w * 0.5 + wt * 0.5
    sy = d * 0.5 - side_len * 0.5
    add_box("LeftWallCore", (wt, side_len, wall_h), (sx, sy, wall_h * 0.5), pal["wall_panel"], bevel=0.012)
    add_box("LeftBaseboard", (wt + 0.03, side_len, 0.12), (sx + 0.015, sy, 0.06), pal["gunmetal"], bevel=0.008)
    add_box("LeftCoping", (wt + 0.04, side_len + 0.02, 0.06), (sx, sy, wall_h + 0.03), pal["titanium"], bevel=0.008)
    add_box("CornerColumn", (0.16, 0.16, wall_h + 0.08), (-w * 0.5 + 0.08, d * 0.5 - 0.08, (wall_h + 0.08) * 0.5), pal["titanium"], bevel=0.012)

    # Upper conduit raceway + linear LED cove
    add_box("BackLightCove", (w - 0.5, 0.07, 0.045), (0, by - 0.08, wall_h - 0.14), pal["gunmetal"], bevel=0.005)
    add_box("BackLightLED", (w - 0.58, 0.03, 0.018), (0, by - 0.09, wall_h - 0.165), pal["optic_led"], bevel=0.0)

    if expanded:
        # Overhead cantilevered lighting truss & Poly Haven caged lamps
        truss_z = wall_h + 0.35
        for tx in (-3.2, 0.0, 3.2):
            add_box(f"TrussArm_{tx}", (0.07, 3.8, 0.07), (tx, d * 0.5 - 1.95, truss_z), pal["gunmetal"], bevel=0.008)
            add_box(f"LinearFixture_{tx}", (1.45, 0.11, 0.05), (tx, d * 0.5 - 3.3, truss_z - 0.06), pal["titanium"], bevel=0.006)
            add_box(f"LinearStrip_{tx}", (1.36, 0.06, 0.015), (tx, d * 0.5 - 3.3, truss_z - 0.09), pal["optic_led"], bevel=0.0)
        add_box("CrossTruss", (8.2, 0.07, 0.07), (0, d * 0.5 - 3.3, truss_z + 0.06), pal["gunmetal"], bevel=0.008)
        import_polyhaven(
            ph_dir,
            "caged_hanging_light",
            pal,
            uniform_height=0.45,
            loc=(-1.6, d * 0.5 - 2.1, wall_h - 0.15),
            max_verts_total=2200,
            default_mat_key="gunmetal",
        )
        import_polyhaven(
            ph_dir,
            "caged_hanging_light",
            pal,
            uniform_height=0.45,
            loc=(1.6, d * 0.5 - 2.1, wall_h - 0.15),
            max_verts_total=2200,
            default_mat_key="gunmetal",
        )
        # Front-right corner calibration fiducial
        add_box("CalibrationCorner", (0.28, 0.28, 0.025), (w * 0.5 - 0.28, -d * 0.5 + 0.28, 0.015), pal["voltage_led"], bevel=0.004)


# ─────────────────────────────────────────────────────────────────────────────
# 2. Scene 01 · Dining & Counter Workstations
# ─────────────────────────────────────────────────────────────────────────────
def build_pos_counter(pal: dict, ph_dir: str):
    # Sculpted L-shaped commercial counter with vertical architectural slats
    add_box("CounterToeKick", (2.10, 0.80, 0.10), (0.05, 0.0, 0.05), pal["carbon"], bevel=0.006)
    body = add_box("CounterBody", (2.18, 0.88, 0.78), (0.05, 0.0, 0.49), pal["gunmetal"], bevel=0.014)
    boolean_cut(body, (0.58, 0.42, 0.28), (-0.58, -0.05, 0.80))
    for i in range(11):
        sx = -0.92 + i * 0.19
        add_box(f"FrontSlat_{i}", (0.045, 0.03, 0.72), (sx, -0.45, 0.49), pal["titanium"], bevel=0.005)

    top = add_box("CounterTop", (2.26, 0.96, 0.06), (0.05, 0.0, 0.91), pal["satin_steel"], bevel=0.010)
    boolean_cut(top, (0.54, 0.38, 0.12), (-0.58, -0.05, 0.91))

    # Return wing on left (-X)
    add_box("ReturnWingBody", (0.72, 0.92, 0.78), (-0.98, -0.36, 0.49), pal["gunmetal"], bevel=0.014)
    add_box("ReturnWingTop", (0.78, 0.98, 0.06), (-0.98, -0.36, 0.91), pal["satin_steel"], bevel=0.010)

    # Glass pastry / pickup guard on right
    add_box("GuardPostL", (0.03, 0.03, 0.36), (0.48, -0.40, 1.12), pal["satin_steel"], bevel=0.004)
    add_box("GuardPostR", (0.03, 0.03, 0.36), (1.08, -0.40, 1.12), pal["satin_steel"], bevel=0.004)
    add_box("GuardGlass", (0.62, 0.018, 0.32), (0.78, -0.40, 1.13), pal["glass"], bevel=0.003)
    add_box("GuardTopShelf", (0.66, 0.28, 0.022), (0.78, -0.30, 1.30), pal["glass"], bevel=0.004)

    # Poly Haven CashRegister_01 + Stool + Cups
    import_polyhaven(
        ph_dir,
        "CashRegister_01",
        pal,
        target_size=(0.44, 0.44, 0.40),
        loc=(0.14, 0.02, 0.94),
        rot_z_deg=0.0,
        max_verts_total=3800,
        default_mat_key="titanium",
    )
    import_polyhaven(
        ph_dir,
        "bar_chair_round_01",
        pal,
        uniform_height=0.68,
        loc=(0.20, 0.72, 0.0),
        max_verts_total=2600,
        default_mat_key="gunmetal",
    )

    # Dual-screen articulated VESA POS monitor + NFC reader + handheld scanner
    add_cyl("POSPole", 0.024, 0.38, (-0.18, 0.08, 1.13), pal["satin_steel"])
    add_box("POSScreenMain", (0.42, 0.035, 0.27), (-0.18, 0.12, 1.30), pal["carbon"], bevel=0.006, rot=(math.radians(16), 0, 0))
    add_box("POSDisplayFace", (0.38, 0.008, 0.23), (-0.18, 0.14, 1.305), pal["optic_led"], bevel=0.0, rot=(math.radians(16), 0, 0))
    add_box("CustomerScreen", (0.24, 0.028, 0.16), (-0.18, -0.02, 1.22), pal["titanium"], bevel=0.005, rot=(math.radians(-18), 0, 0))

    # Gooseneck barcode scanner + laser indicator
    add_cyl("ScannerBase", 0.065, 0.03, (-0.42, -0.14, 0.955), pal["carbon"])
    add_curve_tube("ScannerNeck", [(-0.42, -0.14, 0.96), (-0.42, -0.16, 1.10), (-0.42, -0.23, 1.18)], 0.012, pal["satin_steel"])
    add_box("ScannerHead", (0.075, 0.12, 0.055), (-0.42, -0.25, 1.18), pal["gunmetal"], bevel=0.008, rot=(math.radians(28), 0, 0))
    add_box("ScannerLaser", (0.05, 0.01, 0.012), (-0.42, -0.30, 1.16), pal["voltage_led"], bevel=0.0)

    # Takeaway carton + beverage cup & snap-lock lid dispenser stack
    add_box("TakeawayBox1", (0.24, 0.20, 0.14), (-0.58, -0.05, 0.78), pal["kraft_box"], bevel=0.008, rot=(0, 0, 0.15))
    add_box("TakeawayBox2", (0.22, 0.18, 0.11), (0.74, -0.10, 0.995), pal["ceramic"], bevel=0.008, rot=(0, 0, -0.1))
    for i, cx in enumerate((-0.96, -0.96)):
        cy = -0.52 + i * 0.24
        add_cyl(f"CupStack_{i}", 0.048, 0.24, (cx, cy, 1.06), pal["satin_steel"])
        add_cyl(f"LidCap_{i}", 0.051, 0.03, (cx, cy, 1.19), pal["ceramic"])
    add_cyl("HotCupActive", 0.045, 0.14, (-0.75, -0.28, 1.01), pal["ceramic"])
    add_cyl("HotCupSleeve", 0.047, 0.055, (-0.75, -0.28, 1.01), pal["kraft_box"])
    add_cyl("HotCupLid", 0.049, 0.022, (-0.75, -0.28, 1.09), pal["carbon"])


def build_espresso_bar(pal: dict, ph_dir: str):
    # Barista counter + Poly Haven CoffeeCart_01 & porcelain tea_set_01
    add_box("BarToe", (2.22, 0.88, 0.10), (0, 0, 0.05), pal["carbon"], bevel=0.006)
    add_box("BarCabinet", (2.30, 0.94, 0.78), (0, 0, 0.49), pal["gunmetal"], bevel=0.014)
    for d_idx, dx in enumerate((-0.72, 0.0, 0.72)):
        add_box(f"BarDoor_{d_idx}", (0.68, 0.03, 0.68), (dx, -0.475, 0.49), pal["slate_tile"], bevel=0.008)
        add_box(f"BarPull_{d_idx}", (0.22, 0.025, 0.022), (dx, -0.50, 0.74), pal["satin_steel"], bevel=0.004)
    add_box("BarTop", (2.38, 1.02, 0.06), (0, 0, 0.91), pal["satin_steel"], bevel=0.010)

    # Dual-group commercial La Marzocco CAD espresso machine
    add_box("EspBase", (0.86, 0.56, 0.08), (-0.28, 0.06, 0.98), pal["carbon"], bevel=0.008)
    add_box("EspDripTray", (0.80, 0.24, 0.045), (-0.28, -0.16, 0.965), pal["satin_steel"], bevel=0.006)
    add_box("EspBoilerChassis", (0.84, 0.44, 0.38), (-0.28, 0.12, 1.21), pal["titanium"], bevel=0.018, segs=3)
    add_box("EspFrontFascia", (0.78, 0.06, 0.14), (-0.28, -0.10, 1.28), pal["satin_steel"], bevel=0.010)
    add_box("EspCupRail", (0.82, 0.36, 0.035), (-0.28, 0.12, 1.42), pal["satin_steel"], bevel=0.005)

    # Twin groupheads, portafilters, gauges, and articulated steam wands
    for gi, gx in enumerate((-0.48, -0.08)):
        add_cyl(f"GroupHead_{gi}", 0.062, 0.09, (gx, -0.12, 1.18), pal["satin_steel"])
        add_cyl(f"PortafilterBasket_{gi}", 0.052, 0.045, (gx, -0.12, 1.12), pal["satin_steel"])
        add_cyl(
            f"PortafilterHandle_{gi}",
            0.016,
            0.22,
            (gx - 0.04, -0.25, 1.10),
            pal["carbon"],
            rot=(math.radians(78), 0, math.radians(-18 if gi == 0 else 12)),
        )
        add_cyl(
            f"PressureGauge_{gi}",
            0.036,
            0.02,
            (gx, -0.135, 1.29),
            pal["ceramic"],
            rot=(math.radians(90), 0, 0),
        )
    add_box("EspStatusStrip", (0.26, 0.012, 0.016), (-0.28, -0.135, 1.34), pal["voltage_led"], bevel=0.0)

    add_curve_tube("SteamWandL", [(-0.64, -0.08, 1.24), (-0.68, -0.16, 1.12), (-0.65, -0.18, 1.02)], 0.008, pal["satin_steel"])
    add_curve_tube("SteamWandR", [(0.08, -0.08, 1.24), (0.12, -0.16, 1.12), (0.09, -0.18, 1.02)], 0.008, pal["satin_steel"])

    # Twin commercial burr grinders with clear bean hoppers
    for gi, gx in enumerate((0.42, 0.72)):
        add_box(f"GrinderBase_{gi}", (0.20, 0.26, 0.30), (gx, 0.10, 1.09), pal["gunmetal"], bevel=0.012)
        add_cyl(f"GrinderChute_{gi}", 0.035, 0.12, (gx, -0.05, 1.14), pal["satin_steel"], rot=(math.radians(32), 0, 0))
        add_cyl(f"BeanHopper_{gi}", 0.095, 0.22, (gx, 0.10, 1.35), pal["glass"])
        add_cyl(f"HopperLid_{gi}", 0.10, 0.02, (gx, 0.10, 1.47), pal["carbon"])

    # Tamping station, knock-box, milk pitcher & Poly Haven porcelain set
    add_box("TamperMat", (0.34, 0.24, 0.018), (0.42, -0.26, 0.95), pal["carbon"], bevel=0.005)
    add_cyl("TamperBase", 0.032, 0.025, (0.36, -0.26, 0.97), pal["satin_steel"])
    add_cyl("TamperGrip", 0.022, 0.065, (0.36, -0.26, 1.015), pal["gunmetal"])
    add_cyl("MilkPitcher", 0.052, 0.13, (0.54, -0.24, 1.005), pal["satin_steel"])
    add_box("KnockBox", (0.20, 0.22, 0.12), (0.86, -0.18, 1.00), pal["gunmetal"], bevel=0.008)

    import_polyhaven(
        ph_dir,
        "tea_set_01",
        pal,
        target_size=(0.68, 0.34, 0.14),
        loc=(-0.28, 0.12, 1.44),
        max_verts_total=3200,
        default_mat_key="ceramic",
    )
    import_polyhaven(
        ph_dir,
        "CoffeeCart_01",
        pal,
        target_size=(0.82, 0.56, 0.88),
        loc=(-0.92, 0.52, 0.0),
        rot_z_deg=90.0,
        max_verts_total=3600,
        default_mat_key="gunmetal",
    )


def build_dish_bay(pal: dict, ph_dir: str):
    # Commercial stainless scullery sink with Boolean-carved twin deep basins
    sink_top = add_box("SinkDeck", (1.68, 0.84, 0.34), (0.36, 0.12, 0.75), pal["satin_steel"], bevel=0.012)
    boolean_cut(sink_top, (0.48, 0.56, 0.28), (0.02, 0.10, 0.80))
    boolean_cut(sink_top, (0.48, 0.56, 0.28), (0.58, 0.10, 0.80))
    add_box("SinkBacksplash", (1.68, 0.06, 0.32), (0.36, 0.51, 1.06), pal["satin_steel"], bevel=0.008)

    # Corrugated drainboard on right side of sink
    for r in range(6):
        ry = -0.14 + r * 0.09
        add_box(f"DrainRib_{r}", (0.38, 0.025, 0.014), (0.98, ry, 0.93), pal["titanium"], bevel=0.004)

    # Tubular stainless legs + lower rack shelf
    for lx in (-0.42, 1.14):
        for ly in (-0.24, 0.48):
            add_cyl(f"SinkLeg_{lx}_{ly}", 0.024, 0.62, (lx, ly, 0.31), pal["satin_steel"])
    add_box("SinkUnderShelf", (1.58, 0.74, 0.035), (0.36, 0.12, 0.22), pal["titanium"], bevel=0.006)

    # Gooseneck overhead pre-rinse sprayer arch
    add_box("FaucetMixer", (0.24, 0.08, 0.07), (0.30, 0.46, 1.02), pal["satin_steel"], bevel=0.008)
    add_curve_tube(
        "PreRinseGooseneck",
        [(0.30, 0.46, 1.05), (0.30, 0.44, 1.48), (0.30, 0.18, 1.56), (0.30, 0.06, 1.32)],
        0.016,
        pal["satin_steel"],
    )
    add_cyl("SprayNozzle", 0.028, 0.11, (0.30, 0.06, 1.25), pal["gunmetal"])

    # Peg dish-drying rack loaded with 8 upright ceramic plates
    add_box("DishRackFrame", (0.48, 0.46, 0.14), (0.96, 0.12, 0.99), pal["gunmetal"], bevel=0.008)
    for p in range(7):
        px = 0.78 + p * 0.058
        add_cyl(
            f"CeramicPlate_{p}",
            0.125,
            0.016,
            (px, 0.12, 1.08),
            pal["ceramic"],
            rot=(0, math.radians(82), 0),
        )

    # Adjacent bussing station with Poly Haven dining_table, chair & bus tub
    import_polyhaven(
        ph_dir,
        "dining_table",
        pal,
        target_size=(0.96, 0.78, 0.76),
        loc=(-0.82, -0.06, 0.0),
        max_verts_total=1500,
        default_mat_key="gunmetal",
    )
    import_polyhaven(
        ph_dir,
        "dining_chair_02",
        pal,
        uniform_height=0.84,
        loc=(-0.82, -0.62, 0.0),
        rot_z_deg=180.0,
        max_verts_total=2400,
        default_mat_key="titanium",
    )
    tub = add_box("BussingTub", (0.54, 0.40, 0.18), (-0.82, -0.04, 0.85), pal["carbon"], bevel=0.010)
    boolean_cut(tub, (0.48, 0.34, 0.15), (-0.82, -0.04, 0.88))


def build_hot_prep(pal: dict, ph_dir: str):
    # Chef plating pass + Poly Haven electric_stove + heat-lamp gantry
    add_box("PassCabinet", (1.62, 0.88, 0.86), (-0.34, 0.0, 0.43), pal["gunmetal"], bevel=0.014)
    add_box("PassTop", (1.70, 0.96, 0.06), (-0.34, 0.0, 0.89), pal["satin_steel"], bevel=0.010)
    add_cyl("PassPostL", 0.024, 0.56, (-1.08, 0.08, 1.20), pal["satin_steel"])
    add_cyl("PassPostR", 0.024, 0.56, (0.40, 0.08, 1.20), pal["satin_steel"])
    add_box("PassHeatShelf", (1.62, 0.38, 0.04), (-0.34, 0.08, 1.48), pal["satin_steel"], bevel=0.008)
    for hx in (-0.82, -0.34, 0.14):
        add_cyl(f"HeatCone_{hx}", 0.075, 0.09, (hx, 0.08, 1.41), pal["titanium"])
        add_cyl(f"HeatBulb_{hx}", 0.045, 0.02, (hx, 0.08, 1.36), pal["optic_led"])
        add_box(f"PrepPan_{hx}", (0.36, 0.28, 0.08), (hx, -0.10, 0.96), pal["satin_steel"], bevel=0.008)

    import_polyhaven(
        ph_dir,
        "electric_stove",
        pal,
        target_size=(0.68, 0.78, 0.90),
        loc=(0.88, 0.04, 0.0),
        max_verts_total=3500,
        default_mat_key="titanium",
    )


# ─────────────────────────────────────────────────────────────────────────────
# 3. Scene 02 · Retail Shop Workstations
# ─────────────────────────────────────────────────────────────────────────────
def build_retail_gondola(pal: dict, ph_dir: str):
    # Heavy retail gondola shelving spine + stocked arrayed boxes + restock cart
    add_box("GondolaBaseDeck", (2.06, 0.86, 0.14), (-0.20, 0.10, 0.07), pal["gunmetal"], bevel=0.010)
    add_box("GondolaSpineWall", (2.02, 0.07, 1.92), (-0.20, 0.42, 1.03), pal["slate_tile"], bevel=0.008)
    for ux in (-1.16, -0.20, 0.76):
        add_box(f"GondolaUpright_{ux}", (0.055, 0.12, 1.98), (ux, 0.38, 1.02), pal["titanium"], bevel=0.006)

    shelf_zs = (0.52, 0.96, 1.40, 1.82)
    for si, sz in enumerate(shelf_zs):
        add_box(f"ShelfDeck_{si}", (1.98, 0.56, 0.035), (-0.20, 0.12, sz), pal["satin_steel"], bevel=0.005)
        add_box(f"PriceRail_{si}", (1.98, 0.018, 0.038), (-0.20, -0.165, sz - 0.006), pal["titanium"], bevel=0.003)
        if si == 1:
            add_box("ActiveRailBeacon", (0.28, 0.022, 0.022), (-0.12, -0.175, sz - 0.006), pal["voltage_led"], bevel=0.0)

        # Stocked boxes & canisters with realistic facing + deliberate restock slot on tier 1
        for bi in range(7):
            if si == 1 and bi in (3, 4):
                continue
            bx = -1.02 + bi * 0.27
            bh = 0.24 if (si + bi) % 2 == 0 else 0.19
            bmat = pal["ceramic"] if (bi + si) % 3 == 0 else (pal["kraft_box"] if bi % 2 == 0 else pal["titanium"])
            if si == 3 and bi % 2 == 1:
                add_cyl(f"Canister_{si}_{bi}", 0.085, bh, (bx, 0.06, sz + 0.018 + bh * 0.5), bmat)
            else:
                add_box(f"RetailBox_{si}_{bi}", (0.21, 0.30, bh), (bx, 0.05, sz + 0.018 + bh * 0.5), bmat, bevel=0.008)

    # Poly Haven industrial_storage_cart + cardboard_box_01 + plastic tote on right
    import_polyhaven(
        ph_dir,
        "industrial_storage_cart",
        pal,
        target_size=(0.86, 0.58, 0.84),
        loc=(1.12, -0.22, 0.0),
        rot_z_deg=90.0,
        max_verts_total=3200,
        default_mat_key="gunmetal",
    )
    import_polyhaven(
        ph_dir,
        "cardboard_box_01",
        pal,
        target_size=(0.38, 0.32, 0.28),
        loc=(1.12, -0.20, 0.85),
        max_verts_total=2000,
        default_mat_key="kraft_box",
    )


def build_retail_checkout(pal: dict, ph_dir: str):
    # Checkout lane counter with recessed conveyor belt, Boolean scanner window & bagging well
    add_box("LaneBase", (2.26, 0.92, 0.84), (0.0, 0.0, 0.42), pal["gunmetal"], bevel=0.014)
    deck = add_box("LaneTop", (2.34, 0.98, 0.07), (0.0, 0.0, 0.875), pal["satin_steel"], bevel=0.010)
    # Recessed bagging well on right (+X)
    boolean_cut(deck, (0.68, 0.72, 0.14), (0.74, -0.02, 0.88))
    add_box("ConveyorBelt", (0.96, 0.52, 0.022), (-0.62, -0.04, 0.918), pal["carbon"], bevel=0.005)

    # Bi-optic flatbed scanner + vertical tower
    add_box("ScannerBezel", (0.38, 0.36, 0.025), (0.06, -0.04, 0.92), pal["titanium"], bevel=0.005)
    add_box("ScannerGlass", (0.30, 0.28, 0.015), (0.06, -0.04, 0.932), pal["glass"], bevel=0.002)
    add_box("ScannerCross", (0.22, 0.012, 0.018), (0.06, -0.04, 0.935), pal["voltage_led"], bevel=0.0)
    add_box("BiOpticTower", (0.36, 0.12, 0.22), (0.06, 0.20, 1.02), pal["gunmetal"], bevel=0.010)
    add_box("BiOpticWindow", (0.28, 0.015, 0.14), (0.06, 0.138, 1.02), pal["glass"], bevel=0.003)

    # Poly Haven CashRegister_01 + Payment Pinpad + Structured Retail Bags with cord handles
    import_polyhaven(
        ph_dir,
        "CashRegister_01",
        pal,
        target_size=(0.40, 0.40, 0.38),
        loc=(-0.08, 0.24, 0.91),
        max_verts_total=3400,
        default_mat_key="titanium",
    )
    add_cyl("PinpadStalk", 0.02, 0.26, (0.34, -0.28, 1.04), pal["satin_steel"])
    add_box("PinpadHead", (0.13, 0.18, 0.04), (0.34, -0.30, 1.18), pal["carbon"], bevel=0.006, rot=(math.radians(28), 0, 0))

    # Structured upright shopping bag inside recessed bagging well
    bag = add_box("StructuredBag", (0.34, 0.24, 0.38), (0.74, -0.04, 1.01), pal["ceramic"], bevel=0.008)
    boolean_cut(bag, (0.30, 0.20, 0.34), (0.74, -0.04, 1.06))
    add_curve_tube("BagHandleFront", [(0.65, -0.15, 1.19), (0.74, -0.18, 1.32), (0.83, -0.15, 1.19)], 0.007, pal["carbon"])
    add_curve_tube("BagHandleBack", [(0.65, 0.07, 1.19), (0.74, 0.10, 1.32), (0.83, 0.07, 1.19)], 0.007, pal["carbon"])

    import_polyhaven(
        ph_dir,
        "cardboard_box_01",
        pal,
        target_size=(0.28, 0.24, 0.20),
        loc=(-0.54, -0.04, 0.93),
        max_verts_total=1800,
        default_mat_key="kraft_box",
    )


def build_apparel_table(pal: dict, ph_dir: str):
    # Two-tier boutique display island + tubular A-frame garment rail
    for lx in (-1.08, 0.18):
        for ly in (-0.42, 0.42):
            add_box(f"IslandLeg_{lx}_{ly}", (0.05, 0.05, 0.78), (lx, ly, 0.39), pal["gunmetal"], bevel=0.006)
    add_box("IslandLowerDeck", (1.34, 0.92, 0.045), (-0.45, 0.0, 0.34), pal["titanium"], bevel=0.008)
    add_box("IslandMainTop", (1.44, 1.02, 0.055), (-0.45, 0.0, 0.80), pal["satin_steel"], bevel=0.010)
    add_box("IslandRiser", (0.86, 0.38, 0.22), (-0.45, 0.24, 0.93), pal["gunmetal"], bevel=0.008)
    add_box("IslandUpperShelf", (0.96, 0.44, 0.04), (-0.45, 0.24, 1.06), pal["satin_steel"], bevel=0.008)

    # Folded garment stacks on upper & lower tiers
    for sx in (-0.72, -0.18):
        for layer in range(4):
            m = pal["ceramic"] if layer % 2 == 0 else pal["kraft_box"]
            add_box(f"FoldStack_{sx}_{layer}", (0.30, 0.32, 0.038), (sx, 0.24, 1.10 + layer * 0.042), m, bevel=0.010)

    # Active unfolded technical shell jacket laid on front folding mat
    add_box("FoldingMat", (0.76, 0.52, 0.012), (-0.45, -0.18, 0.834), pal["carbon"], bevel=0.004)
    add_box("JacketTorso", (0.42, 0.44, 0.036), (-0.45, -0.18, 0.858), pal["fabric_alt"], bevel=0.012)
    add_box("JacketSleeveL", (0.14, 0.38, 0.030), (-0.72, -0.16, 0.855), pal["fabric_alt"], bevel=0.010, rot=(0, 0, math.radians(18)))
    add_box("JacketSleeveR", (0.14, 0.38, 0.030), (-0.18, -0.16, 0.855), pal["fabric_alt"], bevel=0.010, rot=(0, 0, math.radians(-18)))
    add_box("JacketZipper", (0.018, 0.42, 0.040), (-0.45, -0.18, 0.862), pal["voltage_led"], bevel=0.0)

    # A-Frame retail garment rack on right (+X) with hanging jackets
    add_box("RackFootF", (0.96, 0.06, 0.05), (0.86, -0.36, 0.025), pal["gunmetal"], bevel=0.006)
    add_box("RackFootB", (0.96, 0.06, 0.05), (0.86, 0.36, 0.025), pal["gunmetal"], bevel=0.006)
    for rx in (0.42, 1.30):
        add_curve_tube(f"RackAFrame_{rx}", [(rx, -0.36, 0.04), (rx, 0.0, 1.66), (rx, 0.36, 0.04)], 0.020, pal["satin_steel"])
    add_cyl("GarmentRail", 0.018, 0.96, (0.86, 0.0, 1.64), pal["satin_steel"], rot=(0, math.radians(90), 0))

    for hi in range(6):
        hx = 0.54 + hi * 0.125
        add_curve_tube(f"Hanger_{hi}", [(hx, -0.16, 1.50), (hx, 0.0, 1.63), (hx, 0.16, 1.50)], 0.006, pal["satin_steel"])
        gmat = pal["kraft_box"] if hi % 2 == 0 else pal["fabric_alt"]
        add_box(f"HangingCoat_{hi}", (0.065, 0.44, 0.78), (hx, 0.0, 1.12), gmat, bevel=0.016)


def build_beverage_cooler(pal: dict, ph_dir: str):
    # Upright double-door glass commercial beverage merchandiser (one door slightly ajar)
    shell = add_box("CoolerChassis", (1.68, 0.84, 2.06), (0.0, 0.0, 1.03), pal["gunmetal"], bevel=0.016)
    boolean_cut(shell, (1.52, 0.72, 1.52), (0.0, -0.10, 1.14))
    add_box("CompressorGrille", (1.58, 0.04, 0.28), (0.0, -0.41, 0.20), pal["carbon"], bevel=0.006)
    add_box("HeaderLightbox", (1.60, 0.05, 0.18), (0.0, -0.41, 1.95), pal["optic_led"], bevel=0.004)

    # 4 interior wire shelves stocked with beverage cans
    for si, sz in enumerate((0.52, 0.84, 1.16, 1.48)):
        add_box(f"CoolerShelf_{si}", (1.48, 0.60, 0.024), (0.0, -0.04, sz), pal["satin_steel"], bevel=0.004)
        for ci in range(9):
            cx = -0.60 + ci * 0.15
            cmat = pal["titanium"] if (ci + si) % 2 == 0 else pal["ceramic"]
            add_cyl(f"BevCan_{si}_{ci}", 0.036, 0.13, (cx, -0.12, sz + 0.08), cmat, verts=16)

    # Left closed glass door + Right slightly open articulated glass door
    add_box("DoorFrameL", (0.76, 0.04, 1.54), (-0.39, -0.42, 1.14), pal["satin_steel"], bevel=0.006)
    add_box("DoorGlassL", (0.66, 0.016, 1.42), (-0.39, -0.42, 1.14), pal["glass"], bevel=0.002)
    add_cyl("DoorHandleL", 0.014, 0.56, (-0.06, -0.47, 1.14), pal["titanium"])

    add_box(
        "DoorFrameR",
        (0.76, 0.04, 1.54),
        (0.42, -0.52, 1.14),
        pal["satin_steel"],
        bevel=0.006,
        rot=(0, 0, math.radians(-18)),
    )
    add_box(
        "DoorGlassR",
        (0.66, 0.016, 1.42),
        (0.42, -0.52, 1.14),
        pal["glass"],
        bevel=0.002,
        rot=(0, 0, math.radians(-18)),
    )


# ─────────────────────────────────────────────────────────────────────────────
# 4. Scene 03 · Smart Factory Workstations
# ─────────────────────────────────────────────────────────────────────────────
def build_factory_assembly(pal: dict, ph_dir: str):
    # Poly Haven metal_office_desk + metal_tool_chest + bench_vice_01 + drill_press_01
    import_polyhaven(
        ph_dir,
        "metal_office_desk",
        pal,
        target_size=(2.05, 0.96, 0.82),
        loc=(-0.15, 0.0, 0.0),
        max_verts_total=4200,
        default_mat_key="gunmetal",
    )
    add_box("ESDTopMat", (1.96, 0.88, 0.022), (-0.15, 0.0, 0.832), pal["carbon"], bevel=0.006)

    import_polyhaven(
        ph_dir,
        "metal_tool_chest",
        pal,
        target_size=(0.64, 0.42, 0.56),
        loc=(1.18, 0.08, 0.0),
        max_verts_total=3200,
        default_mat_key="gunmetal",
    )
    import_polyhaven(
        ph_dir,
        "bench_vice_01",
        pal,
        target_size=(0.28, 0.30, 0.22),
        loc=(0.18, -0.10, 0.84),
        max_verts_total=2200,
        default_mat_key="gunmetal",
    )
    import_polyhaven(
        ph_dir,
        "drill_press_01",
        pal,
        target_size=(0.34, 0.48, 0.78),
        loc=(0.62, 0.14, 0.84),
        max_verts_total=4500,
        default_mat_key="titanium",
    )

    # Overhead aluminum extrusion gantry + LED task bar
    add_box("GantryColL", (0.06, 0.06, 1.24), (-1.06, 0.36, 1.46), pal["titanium"], bevel=0.006)
    add_box("GantryColR", (0.06, 0.06, 1.24), (0.76, 0.36, 1.46), pal["titanium"], bevel=0.006)
    add_box("GantryCross", (1.92, 0.07, 0.07), (-0.15, 0.36, 2.08), pal["titanium"], bevel=0.006)
    add_box("TaskLightHood", (1.44, 0.12, 0.045), (-0.15, 0.10, 2.02), pal["gunmetal"], bevel=0.006)
    add_box("TaskLightLED", (1.36, 0.07, 0.015), (-0.15, 0.10, 1.995), pal["optic_led"], bevel=0.0)
    add_curve_tube("TorqueBalancer", [(0.18, 0.24, 2.06), (0.22, 0.02, 1.56), (0.20, -0.06, 1.22)], 0.008, pal["voltage_led"])
    add_cyl("TorqueDriver", 0.022, 0.22, (0.20, -0.06, 1.14), pal["satin_steel"])

    # Articulated 6-DOF industrial collaborative robot arm on left of bench
    add_cyl("RobotBaseFlange", 0.16, 0.05, (-0.68, 0.06, 0.865), pal["gunmetal"])
    add_cyl("RobotTurretJ1", 0.12, 0.18, (-0.68, 0.06, 0.98), pal["titanium"])
    add_cyl("RobotShoulderJ2", 0.095, 0.20, (-0.68, 0.06, 1.12), pal["satin_steel"], rot=(0, math.radians(90), 0))
    add_box("RobotUpperArm", (0.11, 0.11, 0.48), (-0.54, 0.04, 1.34), pal["titanium"], bevel=0.014, rot=(0, math.radians(28), 0))
    add_cyl("RobotElbowJ3", 0.08, 0.18, (-0.41, 0.02, 1.55), pal["satin_steel"], rot=(0, math.radians(90), 0))
    add_cyl("RobotForearm", 0.055, 0.42, (-0.22, -0.04, 1.46), pal["titanium"], rot=(math.radians(14), math.radians(68), 0))
    add_cyl("RobotWrist", 0.048, 0.12, (-0.04, -0.08, 1.32), pal["gunmetal"], rot=(math.radians(25), 0, 0))
    add_box("GripperPalm", (0.10, 0.05, 0.04), (-0.02, -0.10, 1.24), pal["satin_steel"], bevel=0.005)
    add_box("GripperFingerL", (0.016, 0.03, 0.08), (-0.05, -0.10, 1.18), pal["voltage_led"], bevel=0.003)
    add_box("GripperFingerR", (0.016, 0.03, 0.08), (0.01, -0.10, 1.18), pal["voltage_led"], bevel=0.003)

    # Clamped CNC servo housing + M3 screw feeder tray
    add_cyl("ServoHousing", 0.085, 0.14, (0.18, -0.10, 1.02), pal["satin_steel"])
    add_box("ScrewFeeder", (0.22, 0.18, 0.09), (-0.18, -0.22, 0.89), pal["gunmetal"], bevel=0.008)


def build_factory_conveyor(pal: dict, ph_dir: str):
    # Multi-roller steel conveyor + optical vision bridge + Poly Haven euro-totes & tool_cart
    add_box("ConvRailF", (2.48, 0.07, 0.13), (-0.12, -0.36, 0.84), pal["gunmetal"], bevel=0.008)
    add_box("ConvRailB", (2.48, 0.07, 0.13), (-0.12, 0.36, 0.84), pal["gunmetal"], bevel=0.008)
    for lx in (-1.22, 0.0, 1.02):
        for ly in (-0.34, 0.34):
            add_box(f"ConvLeg_{lx}_{ly}", (0.065, 0.065, 0.78), (lx, ly, 0.39), pal["gunmetal"], bevel=0.006)
        add_box(f"ConvCross_{lx}", (0.05, 0.68, 0.05), (lx, 0.0, 0.26), pal["titanium"], bevel=0.005)

    for ri in range(17):
        rx = -1.24 + ri * 0.14
        add_cyl(f"SteelRoller_{ri}", 0.032, 0.65, (rx, 0.0, 0.85), pal["satin_steel"], verts=20, rot=(math.radians(90), 0, 0))

    # Under-slung drive motor gearbox
    add_cyl("DriveMotor", 0.11, 0.28, (-0.82, 0.20, 0.62), pal["titanium"], rot=(0, math.radians(90), 0))

    # Optical scanner bridge + Poly Haven Camera_01 vision pod
    add_box("ArchLegF", (0.07, 0.07, 0.68), (-0.42, -0.41, 1.22), pal["titanium"], bevel=0.006)
    add_box("ArchLegB", (0.07, 0.07, 0.68), (-0.42, 0.41, 1.22), pal["titanium"], bevel=0.006)
    add_box("ArchBeam", (0.14, 0.90, 0.09), (-0.42, 0.0, 1.58), pal["gunmetal"], bevel=0.008)
    add_box("ArchLaserBar", (0.04, 0.68, 0.022), (-0.42, 0.0, 1.52), pal["voltage_led"], bevel=0.0)
    import_polyhaven(
        ph_dir,
        "Camera_01",
        pal,
        target_size=(0.18, 0.22, 0.14),
        loc=(-0.42, 0.0, 1.63),
        max_verts_total=1800,
        default_mat_key="carbon",
    )

    # Poly Haven industrial_pastic_container totes on rollers + machined alloy housings
    import_polyhaven(
        ph_dir,
        "industrial_pastic_container",
        pal,
        target_size=(0.56, 0.44, 0.26),
        loc=(0.24, 0.0, 0.89),
        max_verts_total=2600,
        default_mat_key="slate_tile",
    )
    import_polyhaven(
        ph_dir,
        "industrial_pastic_container",
        pal,
        target_size=(0.52, 0.42, 0.24),
        loc=(-0.92, 0.0, 0.89),
        max_verts_total=2400,
        default_mat_key="kraft_box",
    )
    for pi in range(5):
        add_cyl(
            f"AlloyPart_{pi}",
            0.055,
            0.08,
            (0.14 + pi * 0.05, -0.06 + (pi % 2) * 0.12, 1.06),
            pal["satin_steel"],
            rot=(0.4 * pi, 0.3 * pi, 0),
        )

    # Side sorting stand (Poly Haven tool_cart)
    import_polyhaven(
        ph_dir,
        "tool_cart",
        pal,
        target_size=(0.86, 0.54, 0.86),
        loc=(0.56, -0.78, 0.0),
        max_verts_total=3200,
        default_mat_key="gunmetal",
    )


def build_factory_rack(pal: dict, ph_dir: str):
    # 42U Control & Patch Rack + Poly Haven worn_metal_rack & utility_box_01 + braided Bezier cable bundles
    add_box("RackPlinth", (0.96, 0.92, 0.10), (-0.28, 0.04, 0.05), pal["carbon"], bevel=0.008)
    for rx in (-0.70, 0.14):
        for ry in (-0.36, 0.44):
            add_box(f"RackPost_{rx}_{ry}", (0.065, 0.065, 1.98), (rx, ry, 1.04), pal["gunmetal"], bevel=0.006)
    add_box("RackRoof", (0.94, 0.90, 0.07), (-0.28, 0.04, 2.06), pal["gunmetal"], bevel=0.008)
    add_box("RackSideL", (0.03, 0.82, 1.90), (-0.73, 0.04, 1.04), pal["slate_tile"], bevel=0.005)

    # 8 Rack-mounted switch / PLC / patch-panel chassis units
    for ui, uz in enumerate((0.36, 0.58, 0.80, 1.02, 1.24, 1.46, 1.68, 1.88)):
        umat = pal["titanium"] if ui % 2 == 0 else pal["gunmetal"]
        add_box(f"RackUnit_{ui}", (0.78, 0.68, 0.15), (-0.28, 0.06, uz), umat, bevel=0.008)
        add_box(f"PatchFace_{ui}", (0.74, 0.03, 0.11), (-0.28, -0.29, uz), pal["carbon"], bevel=0.004)
        if ui in (3, 5):
            add_box(f"SwitchLED_{ui}", (0.18, 0.012, 0.018), (-0.52, -0.31, uz + 0.02), pal["voltage_led"], bevel=0.0)
        for p in range(6):
            add_box(f"PortBank_{ui}_{p}", (0.08, 0.02, 0.035), (-0.54 + p * 0.105, -0.305, uz - 0.015), pal["satin_steel"], bevel=0.002)

    # Side junction cabinet + Poly Haven utility_box_01
    add_box("SidePedestal", (0.62, 0.62, 0.92), (0.66, 0.06, 0.46), pal["gunmetal"], bevel=0.012)
    import_polyhaven(
        ph_dir,
        "utility_box_01",
        pal,
        target_size=(0.48, 0.36, 0.92),
        loc=(0.66, 0.16, 0.92),
        max_verts_total=2200,
        default_mat_key="titanium",
    )

    # Sweeping multi-cable braided harnesses between rack patch panels and side junction
    for ci in range(7):
        z_start = 0.80 + ci * 0.14
        x_port = -0.44 + (ci % 4) * 0.12
        cmat = pal["voltage_led"] if ci == 3 else (pal["satin_steel"] if ci % 2 == 0 else pal["carbon"])
        add_curve_tube(
            f"PatchHarness_{ci}",
            [
                (x_port, -0.31, z_start),
                (0.14, -0.44 - (ci % 3) * 0.03, z_start - 0.10),
                (0.38, -0.24, 1.05 + (ci % 3) * 0.06),
                (0.56, 0.02, 1.18 + (ci % 4) * 0.08),
            ],
            0.011,
            cmat,
        )


def build_factory_aoi(pal: dict, ph_dir: str):
    # Optical PCB AOI bench + Poly Haven circuit_board, industrial_microscope & Camera_01
    add_box("GraniteBenchLegs", (1.68, 0.92, 0.80), (0.0, 0.0, 0.40), pal["gunmetal"], bevel=0.012)
    add_box("GraniteSlab", (1.78, 1.00, 0.10), (0.0, 0.0, 0.85), pal["slate_tile"], bevel=0.010)

    # XY linear gantry rails
    add_box("XYRailL", (0.08, 0.86, 0.38), (-0.64, 0.0, 1.09), pal["titanium"], bevel=0.008)
    add_box("XYRailR", (0.08, 0.86, 0.38), (0.64, 0.0, 1.09), pal["titanium"], bevel=0.008)
    add_box("XYBridge", (1.38, 0.12, 0.11), (0.0, -0.04, 1.32), pal["satin_steel"], bevel=0.008)
    add_cyl("RingIlluminator", 0.11, 0.035, (-0.08, -0.04, 1.14), pal["optic_led"])

    import_polyhaven(
        ph_dir,
        "circuit_board",
        pal,
        target_size=(0.56, 0.46, 0.06),
        loc=(-0.08, -0.04, 0.905),
        max_verts_total=3600,
        default_mat_key="titanium",
    )
    import_polyhaven(
        ph_dir,
        "industrial_microscope",
        pal,
        uniform_height=0.52,
        loc=(0.42, 0.12, 0.90),
        max_verts_total=3200,
        default_mat_key="satin_steel",
    )


# ─────────────────────────────────────────────────────────────────────────────
# 5. Home Kitchen Workstations (Hero Scene — Apple Slicing & Prep) + Upcoming Sectors
# ─────────────────────────────────────────────────────────────────────────────
def build_kitchen_island(pal: dict, ph_dir: str):
    # Sleek matte carbon & slate kitchen prep island with walnut cutting board, red apples, chef knife & white bowl
    add_box("IslandPlinth", (2.06, 0.94, 0.08), (0.0, 0.06, 0.04), pal["carbon"], bevel=0.008)
    add_box("IslandCabinet", (2.14, 1.00, 0.78), (0.0, 0.06, 0.47), pal["gunmetal"], bevel=0.014)
    # Waterfall side slabs + slate countertop
    add_box("WaterfallL", (0.06, 1.08, 0.92), (-1.10, 0.06, 0.46), pal["slate_alt"], bevel=0.010)
    add_box("WaterfallR", (0.06, 1.08, 0.92), (1.10, 0.06, 0.46), pal["slate_alt"], bevel=0.010)
    add_box("SlateCounterTop", (2.26, 1.08, 0.06), (0.0, 0.06, 0.89), pal["carbon"], bevel=0.010)

    # Front drawer faces & satin steel pulls
    for dx in (-0.68, 0.0, 0.68):
        for dz in (0.34, 0.66):
            add_box(f"DrawerFace_{dx}_{dz}", (0.62, 0.025, 0.26), (dx, -0.45, dz), pal["slate_tile"], bevel=0.006)
            add_box(f"DrawerPull_{dx}_{dz}", (0.24, 0.03, 0.02), (dx, -0.475, dz + 0.07), pal["satin_steel"], bevel=0.004)

    # Overhead architectural pendant light bar
    for px in (-0.72, 0.72):
        add_cyl(f"PendantRod_{px}", 0.012, 0.56, (px, 0.06, 1.88), pal["titanium"])
    add_box("PendantHousing", (1.68, 0.10, 0.05), (0.0, 0.06, 1.60), pal["gunmetal"], bevel=0.008)
    add_box("PendantDiffuser", (1.60, 0.06, 0.018), (0.0, 0.06, 1.57), pal["optic_led"], bevel=0.0)

    # Hero Walnut Cutting Board + Red Apples + Chef Knife + Ceramic Bowl
    import_polyhaven(
        ph_dir,
        "wooden_cutting_board",
        pal,
        target_size=(0.64, 0.44, 0.04),
        loc=(-0.10, 0.04, 0.92),
        max_verts_total=2600,
        default_mat_key="walnut_wood",
    )
    for ai, (ax, ay, sc) in enumerate(((-0.26, 0.08, 0.105), (-0.12, 0.14, 0.10), (0.04, 0.02, 0.088))):
        import_polyhaven(
            ph_dir,
            "food_apple_01",
            pal,
            uniform_height=sc,
            loc=(ax, ay, 0.96),
            rot_z_deg=ai * 48.0,
            max_verts_total=1400,
            default_mat_key="apple_red",
        )
    import_polyhaven(
        ph_dir,
        "fish_knife",
        pal,
        target_size=(0.34, 0.06, 0.026),
        loc=(0.28, -0.02, 0.922),
        rot_z_deg=76.0,
        max_verts_total=1800,
        default_mat_key="satin_steel",
    )
    add_box("KnifeVoltageAccent", (0.024, 0.024, 0.016), (0.29, -0.09, 0.935), pal["voltage_led"], bevel=0.0)
    import_polyhaven(
        ph_dir,
        "wooden_bowl_01",
        pal,
        target_size=(0.28, 0.28, 0.115),
        loc=(0.44, 0.22, 0.92),
        max_verts_total=1800,
        default_mat_key="ceramic",
    )

    # Counter stools tucked along back side
    for sx in (-0.56, 0.56):
        import_polyhaven(
            ph_dir,
            "bar_chair_round_01",
            pal,
            uniform_height=0.64,
            loc=(sx, 0.78, 0.0),
            max_verts_total=1800,
            default_mat_key="titanium",
        )


def build_kitchen_sink(pal: dict, ph_dir: str):
    # Undermount double-basin stainless kitchen sink + gooseneck tap + dish rack & ceramic plates
    cab = add_box("KitchenSinkCab", (1.96, 0.86, 0.86), (0.0, 0.04, 0.43), pal["gunmetal"], bevel=0.014)
    top = add_box("KitchenSinkTop", (2.04, 0.92, 0.06), (0.0, 0.04, 0.89), pal["carbon"], bevel=0.010)
    for bx in (-0.34, 0.22):
        boolean_cut(cab, (0.50, 0.52, 0.34), (bx, 0.04, 0.74))
        boolean_cut(top, (0.50, 0.52, 0.14), (bx, 0.04, 0.89))
        basin = add_box(f"SinkBasin_{bx}", (0.52, 0.54, 0.28), (bx, 0.04, 0.74), pal["satin_steel"], bevel=0.008)
        boolean_cut(basin, (0.47, 0.49, 0.28), (bx, 0.04, 0.77))

    add_box("SinkBacksplash", (2.04, 0.05, 0.28), (0.0, 0.475, 1.05), pal["slate_tile"], bevel=0.008)
    add_curve_tube(
        "KitchenGooseneckTap",
        [(-0.06, 0.36, 0.92), (-0.06, 0.36, 1.24), (-0.06, 0.16, 1.32), (-0.06, 0.06, 1.18)],
        0.018,
        pal["satin_steel"],
    )
    add_cyl("TapBase", 0.032, 0.06, (-0.06, 0.36, 0.95), pal["titanium"])

    # Slotted drying rack with upright ceramic plates & bowl
    add_box("DishRackTray", (0.46, 0.48, 0.04), (0.72, 0.04, 0.94), pal["titanium"], bevel=0.006)
    for pi in range(5):
        px = 0.57 + pi * 0.07
        add_cyl(f"CleanPlate_{pi}", 0.13, 0.018, (px, 0.04, 1.07), pal["ceramic"], rot=(0, math.radians(82), 0))
    import_polyhaven(
        ph_dir,
        "wooden_bowl_01",
        pal,
        target_size=(0.22, 0.22, 0.09),
        loc=(-0.76, 0.02, 0.92),
        max_verts_total=1500,
        default_mat_key="ceramic",
    )


def build_kitchen_stove(pal: dict, ph_dir: str):
    # Electric stove + architectural range hood + enamel pot + side kettle & ceramic mugs counter
    import_polyhaven(
        ph_dir,
        "electric_stove",
        pal,
        target_size=(0.78, 0.80, 0.90),
        loc=(-0.48, 0.06, 0.0),
        max_verts_total=3200,
        default_mat_key="titanium",
    )
    import_polyhaven(
        ph_dir,
        "pot_enamel_01",
        pal,
        target_size=(0.28, 0.24, 0.16),
        loc=(-0.34, -0.02, 0.90),
        max_verts_total=2000,
        default_mat_key="gunmetal",
    )

    add_box("SideKettleCab", (1.06, 0.82, 0.86), (0.48, 0.06, 0.43), pal["gunmetal"], bevel=0.012)
    add_box("SideKettleTop", (1.12, 0.88, 0.06), (0.48, 0.06, 0.89), pal["carbon"], bevel=0.010)
    import_polyhaven(
        ph_dir,
        "vintage_electric_kettle",
        pal,
        uniform_height=0.25,
        loc=(0.34, 0.04, 0.92),
        rot_z_deg=-35.0,
        max_verts_total=2400,
        default_mat_key="satin_steel",
    )
    import_polyhaven(
        ph_dir,
        "tea_set_01",
        pal,
        target_size=(0.34, 0.26, 0.14),
        loc=(0.72, 0.06, 0.92),
        max_verts_total=2000,
        default_mat_key="ceramic",
    )

    add_box("HoodCanopy", (0.92, 0.64, 0.10), (-0.48, 0.10, 1.66), pal["satin_steel"], bevel=0.010)
    add_box("HoodChimney", (0.34, 0.32, 0.56), (-0.48, 0.18, 1.98), pal["titanium"], bevel=0.008)


def build_kitchen_laundry(pal: dict, ph_dir: str):
    # Utility & front-load washer/dryer bay with folding counter slab
    for wi, wx in enumerate((-0.44, 0.44)):
        add_box(f"WasherChassis_{wi}", (0.76, 0.76, 0.88), (wx, 0.06, 0.44), pal["titanium"], bevel=0.016)
        add_box(f"WasherPanel_{wi}", (0.72, 0.03, 0.14), (wx, -0.33, 0.78), pal["gunmetal"], bevel=0.005)
        add_cyl(f"DrumBezel_{wi}", 0.23, 0.05, (wx, -0.33, 0.42), pal["satin_steel"], rot=(math.radians(90), 0, 0))
        add_cyl(f"DrumWindow_{wi}", 0.18, 0.03, (wx, -0.34, 0.42), pal["glass"], rot=(math.radians(90), 0, 0))
    add_box("FoldingSlab", (1.76, 0.84, 0.05), (0.0, 0.06, 0.91), pal["carbon"], bevel=0.010)
    for si in range(3):
        add_box(
            f"FoldedLinen_{si}",
            (0.38, 0.30, 0.045),
            (0.38, 0.04, 0.96 + si * 0.048),
            pal["ceramic"] if si % 2 == 0 else pal["fabric_alt"],
            bevel=0.010,
        )


def build_sector_warehouse(pal: dict, ph_dir: str):
    # High-bay steel pallet racking + cartons + totes + Autonomous Mobile Robot (AMR)
    import_polyhaven(
        ph_dir,
        "steel_frame_shelves_01",
        pal,
        target_size=(3.10, 1.05, 2.35),
        loc=(-0.35, 0.58, 0.0),
        max_verts_total=3800,
        default_mat_key="titanium",
    )
    for px in (-1.25, -0.35, 0.55):
        for pz in (0.14, 1.18):
            import_polyhaven(
                ph_dir,
                "cardboard_box_01",
                pal,
                target_size=(0.48, 0.42, 0.36),
                loc=(px, 0.55, pz),
                max_verts_total=1200,
                default_mat_key="kraft_box",
            )
    import_polyhaven(
        ph_dir,
        "industrial_storage_cart",
        pal,
        target_size=(1.05, 0.68, 0.92),
        loc=(-1.35, -0.68, 0.0),
        max_verts_total=2500,
        default_mat_key="gunmetal",
    )
    # Autonomous Mobile Robot (AMR) deck
    add_box("AMRChassis", (1.02, 0.74, 0.24), (1.10, -0.58, 0.16), pal["gunmetal"], bevel=0.022, segs=3)
    add_box("AMRLiftDeck", (0.90, 0.64, 0.04), (1.10, -0.58, 0.30), pal["satin_steel"], bevel=0.008)
    add_cyl("AMRLiDAR", 0.065, 0.08, (1.52, -0.58, 0.32), pal["titanium"])


def build_sector_wetlab(pal: dict, ph_dir: str):
    # Biosafety laminar-flow hood + wet-lab bench + microscope + centrifuge
    add_box("HoodStand", (1.56, 0.84, 0.78), (-0.86, 0.24, 0.39), pal["gunmetal"], bevel=0.012)
    hood = add_box("BiosafetyHood", (1.62, 0.88, 1.26), (-0.86, 0.24, 1.41), pal["titanium"], bevel=0.016)
    boolean_cut(hood, (1.44, 0.72, 0.86), (-0.86, 0.10, 1.28))
    add_box("HoodSashGlass", (1.46, 0.02, 0.62), (-0.86, -0.19, 1.40), pal["glass"], bevel=0.003)
    add_box("HoodUVLight", (1.32, 0.06, 0.02), (-0.86, 0.18, 1.70), pal["optic_led"], bevel=0.0)

    # Sterile stainless wet-lab island bench
    add_box("LabBenchCabinet", (1.68, 0.88, 0.82), (0.98, -0.16, 0.41), pal["gunmetal"], bevel=0.012)
    add_box("LabBenchTop", (1.76, 0.94, 0.06), (0.98, -0.16, 0.85), pal["satin_steel"], bevel=0.010)
    import_polyhaven(
        ph_dir,
        "industrial_microscope",
        pal,
        uniform_height=0.48,
        loc=(0.56, -0.12, 0.88),
        max_verts_total=2800,
        default_mat_key="satin_steel",
    )
    add_box("CentrifugeBase", (0.38, 0.42, 0.18), (1.32, -0.14, 0.97), pal["ceramic"], bevel=0.014)
    add_cyl("CentrifugeDome", 0.15, 0.10, (1.32, -0.14, 1.11), pal["titanium"])


def main():
    args = parse_args()
    ph_dir = os.path.abspath(args.polyhaven_dir)
    out_dir = os.path.abspath(args.out_dir)
    if args.download:
        ensure_polyhaven_assets(ph_dir, out_dir)

    jobs = [
        ("room_island.glb", lambda pal: build_room_shell(pal, ph_dir, 6.0, 4.8, 1.55, expanded=False)),
        ("room_expanded.glb", lambda pal: build_room_shell(pal, ph_dir, 11.2, 8.2, 2.42, expanded=True)),
        ("kitchen_island.glb", lambda pal: build_kitchen_island(pal, ph_dir)),
        ("kitchen_sink.glb", lambda pal: build_kitchen_sink(pal, ph_dir)),
        ("kitchen_stove.glb", lambda pal: build_kitchen_stove(pal, ph_dir)),
        ("kitchen_laundry.glb", lambda pal: build_kitchen_laundry(pal, ph_dir)),
        ("pos_counter.glb", lambda pal: build_pos_counter(pal, ph_dir)),
        ("espresso_bar.glb", lambda pal: build_espresso_bar(pal, ph_dir)),
        ("dish_bay.glb", lambda pal: build_dish_bay(pal, ph_dir)),
        ("hot_prep.glb", lambda pal: build_hot_prep(pal, ph_dir)),
        ("retail_gondola.glb", lambda pal: build_retail_gondola(pal, ph_dir)),
        ("retail_checkout.glb", lambda pal: build_retail_checkout(pal, ph_dir)),
        ("apparel_table.glb", lambda pal: build_apparel_table(pal, ph_dir)),
        ("beverage_cooler.glb", lambda pal: build_beverage_cooler(pal, ph_dir)),
        ("factory_assembly.glb", lambda pal: build_factory_assembly(pal, ph_dir)),
        ("factory_conveyor.glb", lambda pal: build_factory_conveyor(pal, ph_dir)),
        ("factory_rack.glb", lambda pal: build_factory_rack(pal, ph_dir)),
        ("factory_aoi.glb", lambda pal: build_factory_aoi(pal, ph_dir)),
        ("sector_warehouse.glb", lambda pal: build_sector_warehouse(pal, ph_dir)),
        ("sector_wetlab.glb", lambda pal: build_sector_wetlab(pal, ph_dir)),
    ]

    for filename, builder in jobs:
        pal = reset_scene()
        builder(pal)
        export_glb(out_dir, filename)

    print("ALL 20 BLENDER CAD GLB MODELS EXPORTED SUCCESSFULLY.")


if __name__ == "__main__":
    main()
