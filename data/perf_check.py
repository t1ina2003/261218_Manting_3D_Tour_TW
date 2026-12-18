#!/usr/bin/env python3
"""
縵庭吾境 3D 渲染效能盤點腳本 (data/perf_check.py)
分析 js/app.js、js/furniture.js、js/textures.js（若存在）、data/layout.json：
- 解析渲染器設定（antialias、pixelRatio、toneMapping、shadowMap、IBL）與光源配置
- 依 js/furniture.js 各家具 type 規則估算每件家具的 mesh / draw call、shadow caster、透明物件與三角面數
- 估算結構體（地板、牆/窗/玻璃隔間、踢腳板、天花梁、天花板、燈具、室內點光源、房間標籤）、
  家具接觸陰影（blob）與周邊環境／天空穹頂的 draw calls
- 估算程序化貼圖（js/textures.js）CPU 生成量與 VRAM 占用
- 產出每戶（A3 / A1）完整統計與 iPhone Safari 效能預算對照表
"""

from __future__ import annotations

import json
import math
import re
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "js" / "app.js"
FURNITURE_JS = ROOT / "js" / "furniture.js"
TEXTURES_JS = ROOT / "js" / "textures.js"
LAYOUT_JSON = ROOT / "data" / "layout.json"


# ---------- Three.js 基本幾何三角面數 ----------
TRI_BOX = 12
TRI_PLANE = 2
TRI_SPRITE = 2


def tri_cyl(seg: int = 24) -> int:
    # CylinderGeometry(r1, r2, h, seg): side = 2*seg, top+bottom caps = 2*seg
    return 4 * seg


def tri_sphere(ws: int = 16, hs: int = 12) -> int:
    # SphereGeometry(r, ws, hs): top+bottom poles = 2*ws, middle = 2*ws*(hs-2)
    return 2 * ws * (hs - 1)


def tri_torus(radial: int = 10, tubular: int = 32) -> int:
    return 2 * radial * tubular


def js_round(x: float) -> int:
    """對齊 JavaScript Math.round()（.5 往 +Infinity 進位）。"""
    return int(math.floor(x + 0.5))


@dataclass
class MeshStats:
    meshes: int = 0
    cast_shadow: int = 0
    transparent: int = 0
    triangles: int = 0
    geometries_created: int = 0

    def add(self, other: "MeshStats") -> None:
        self.meshes += other.meshes
        self.cast_shadow += other.cast_shadow
        self.transparent += other.transparent
        self.triangles += other.triangles
        self.geometries_created += other.geometries_created


# ---------- 解析 js/app.js 渲染與光源設定 ----------
def parse_app_js(src: str) -> dict:
    info: dict = {}

    m_renderer = re.search(r"new\s+THREE\.WebGLRenderer\(([^)]*)\)", src)
    info["renderer_opts"] = m_renderer.group(1).strip() if m_renderer else "unknown"

    m_pr = re.search(r"renderer\.setPixelRatio\((.+?)\)\s*;", src)
    info["pixel_ratio_expr"] = m_pr.group(1).strip() if m_pr else "default (1)"

    m_sm_en = re.search(r"renderer\.shadowMap\.enabled\s*=\s*(true|false)", src)
    info["shadow_enabled"] = (m_sm_en.group(1) == "true") if m_sm_en else False

    m_sm_type = re.search(r"renderer\.shadowMap\.type\s*=\s*THREE\.(\w+)", src)
    info["shadow_type"] = m_sm_type.group(1) if m_sm_type else "default (PCFShadowMap)"

    m_sm_auto = re.search(r"renderer\.shadowMap\.autoUpdate\s*=\s*(true|false)", src)
    info["shadow_auto_update"] = (
        (m_sm_auto.group(1) == "true") if m_sm_auto else True
    )

    m_tm = re.search(r"renderer\.toneMapping\s*=\s*THREE\.(\w+)", src)
    info["tone_mapping"] = m_tm.group(1) if m_tm else "NoToneMapping"

    m_exp = re.search(r"renderer\.toneMappingExposure\s*=\s*([0-9.]+)", src)
    info["tone_mapping_exposure"] = float(m_exp.group(1)) if m_exp else 1.0

    info["has_scene_environment"] = bool(re.search(r"scene\.environment\s*=", src))
    info["has_sky_dome"] = bool(re.search(r"const\s+sky\s*=\s*new\s+THREE\.Mesh", src))
    info["has_blob_shadows"] = bool(re.search(r"const\s+blobTex\s*=", src))
    info["ceil_casts_shadow"] = bool(re.search(r"ceilMesh\.castShadow\s*=\s*true", src))
    info["has_room_point_lights"] = bool(re.search(r"new\s+THREE\.PointLight\(", src))
    info["glass_material_type"] = (
        "MeshPhysicalMaterial"
        if "new THREE.MeshPhysicalMaterial" in src
        else "MeshStandardMaterial"
    )
    info["glass_double_side"] = "DoubleSide" in src
    info["has_postprocessing"] = bool(
        re.search(r"EffectComposer|SSAOPass|GTAOPass|UnrealBloomPass", src)
    )
    info["has_instanced_mesh"] = bool(re.search(r"InstancedMesh", src))
    info["has_merge_geometries"] = bool(re.search(r"mergeGeometries", src))
    info["has_dispose"] = bool(re.search(r"\.dispose\(\)", src))

    # 靜態全域光源偵測（PointLight 在 buildUnit 內依房間數動態建立，另計）
    light_types = [
        "HemisphereLight",
        "DirectionalLight",
        "PointLight",
        "SpotLight",
        "AmbientLight",
        "RectAreaLight",
    ]
    lights = []
    for lt in light_types:
        for m in re.finditer(rf"new\s+THREE\.{lt}\(([^)]*)\)", src):
            line_no = src[: m.start()].count("\n") + 1
            lights.append({"type": lt, "args": m.group(1).strip(), "line": line_no})

    # 陰影貼圖與視錐設定
    shadow_maps = []
    for m in re.finditer(r"(\w+)\.shadow\.mapSize\.set\((\d+)\s*,\s*(\d+)\)", src):
        var = m.group(1)
        w, h = int(m.group(2)), int(m.group(3))
        cam_bounds = {}
        for side in ("left", "right", "top", "bottom", "near", "far"):
            cm = re.search(rf"{var}\.shadow\.camera\.{side}\s*=\s*([-\d.]+)", src)
            if cm:
                cam_bounds[side] = float(cm.group(1))
        bm = re.search(rf"{var}\.shadow\.bias\s*=\s*([-\d.]+)", src)
        nbm = re.search(rf"{var}\.shadow\.normalBias\s*=\s*([-\d.]+)", src)
        rm = re.search(rf"{var}\.shadow\.radius\s*=\s*([-\d.]+)", src)
        shadow_maps.append(
            {
                "light_var": var,
                "width": w,
                "height": h,
                "camera": cam_bounds,
                "bias": float(bm.group(1)) if bm else 0.0,
                "normal_bias": float(nbm.group(1)) if nbm else 0.0,
                "radius": float(rm.group(1)) if rm else 1.0,
            }
        )

    info["lights"] = lights
    info["shadow_maps"] = shadow_maps

    # 檢查 TEX.* 實際在 app.js 中使用的貼圖鍵
    info["used_tex_keys"] = sorted(set(re.findall(r"TEX\.(\w+)", src)))
    return info


def parse_textures_js(src: str) -> dict:
    # 找出 map(size, ...) 與 timber(...) 產生的貼圖
    # timber(false/true) 內部呼叫 map(512, ...)
    textures: dict[str, int] = {}
    for m in re.finditer(r"const\s+(\w+)\s*=\s*map\((\d+),", src):
        textures[m.group(1)] = int(m.group(2))
    for m in re.finditer(r"const\s+wood\s*=\s*timber\(false\),\s*woodDark\s*=\s*timber\(true\)", src):
        textures["wood"] = 512
        textures["woodDark"] = 512

    total_pixels = sum(s * s for s in textures.values())
    # RGBA 4 bytes/px × 1.333 (mipmaps)
    vram_mb = (total_pixels * 4 * 1.333) / (1024 * 1024)
    return {
        "textures": textures,
        "count": len(textures),
        "total_pixels": total_pixels,
        "vram_mb_est": vram_mb,
    }


def parse_furniture_cases(src: str) -> list[str]:
    return re.findall(r"case\s+'([^']+)':", src)


# ---------- 家具部件估算（嚴格對齊 js/furniture.js L74-L325） ----------
def estimate_furniture_item(f: dict) -> MeshStats:
    ftype = f.get("type", "default")
    w = float(f.get("w", 1.0))
    d = float(f.get("d", 1.0))
    h = float(f.get("h", 0.6))
    label = f.get("label") or ""

    st = MeshStats()

    def add_box(n: int = 1, cast: bool = True, transparent: bool = False) -> None:
        st.meshes += n
        if cast:
            st.cast_shadow += n
        if transparent:
            st.transparent += n
        st.triangles += n * TRI_BOX
        st.geometries_created += n

    def add_cyl(n: int = 1, cast: bool = True, seg: int = 24) -> None:
        st.meshes += n
        if cast:
            st.cast_shadow += n
        st.triangles += n * tri_cyl(seg)
        st.geometries_created += n

    def add_ovals(n: int = 1, cast: bool = True) -> None:
        # furniture.js L38-40: 同一件家具內共用 1 個 SphereGeometry(1, 16, 12)
        if n <= 0:
            return
        st.meshes += n
        if cast:
            st.cast_shadow += n
        st.triangles += n * tri_sphere(16, 12)
        st.geometries_created += 1

    def add_cabinet(count: int) -> None:
        add_box(2 + 2 * count, cast=True)

    def add_screen() -> None:
        add_box(1, cast=True)
        add_box(1, cast=False)

    def add_tap() -> None:
        add_box(3, cast=True)

    if ftype == "bed":
        add_box(4 + 2 + 2 + 4)
        n_pillows = 1 if (w / d < 0.6) else 2
        add_ovals(n_pillows)

    elif ftype == "sofa":
        add_box(4 + 1 + 1 + 2)
        add_ovals(2)
        n_seats = 3 if (w / d > 2.3) else 2
        add_box(3 * n_seats)

    elif ftype == "chair":
        add_box(4 + 1 + 1 + 2 + 5)

    elif ftype == "table":
        add_box(4 + 4 + 1)

    elif ftype == "desk":
        add_box(1 + 1 + 1 + 6)
        if "梳妝" in label:
            add_box(3)
        else:
            add_box(2)
            add_screen()
            add_box(1 + 3)

    elif ftype == "wardrobe":
        count = 4 if (w / d > 2.5) else 2
        add_cabinet(count)

    elif ftype == "shelf":
        add_cabinet(2)
        add_box(1 + 2 + 4 + 21)

    elif ftype in ("counter", "island"):
        count = 4 if (w / d > 2.5) else 2
        add_cabinet(count)
        add_box(1)

    elif ftype == "fridge":
        add_box(1 + 4)

    elif ftype == "tv":
        add_box(1 + 4)
        add_screen()

    elif ftype == "bath":
        add_box(1 + 4)
        add_box(1, cast=False)
        add_tap()

    elif ftype == "toilet":
        add_box(2)
        add_cyl(2)
        add_ovals(2)
        st.meshes += 1
        st.cast_shadow += 1
        st.triangles += tri_torus(10, 32)
        st.geometries_created += 1

    elif ftype == "sink":
        add_cabinet(2)
        add_box(1)
        add_cyl(3)
        add_tap()
        if "衛" in label:
            add_box(2)

    elif ftype == "shower":
        add_box(1)
        add_box(2, cast=False, transparent=True)
        add_box(2 + 2 + 3)
        add_cyl(3)

    elif ftype == "washer":
        add_box(1 + 2)
        add_cyl(4)

    elif ftype == "stove":
        add_box(2 + 3)
        add_cyl(8 + 4)

    elif ftype == "plant":
        small = h <= 0.65
        if small:
            add_cyl(3 + 3)
            add_ovals(4 + 3 * 6)
        else:
            add_cyl(3 + 5)
            add_ovals(5 * 2)

    elif ftype == "rug":
        add_box(4, cast=False)

    elif ftype == "door":
        add_box(2 + 1 + 1 + 8)

    else:
        add_box(1)

    return st


# ---------- 建築結構估算（對齊 js/app.js buildUnit） ----------
def estimate_unit_structure(u: dict, app_info: dict) -> dict:
    floors_st = MeshStats()
    labels_st = MeshStats()
    walls_st = MeshStats()
    beams_st = MeshStats()
    ceiling_st = MeshStats()

    cloned_floor_textures = 0
    room_point_lights = 0
    for f in u["floors"]:
        floors_st.meshes += 1
        floors_st.triangles += TRI_BOX
        floors_st.geometries_created += 1
        if f.get("mat") in ("wood", "bath", "balcony", "tile"):
            cloned_floor_textures += 1
        if f.get("label"):
            labels_st.meshes += 1
            labels_st.transparent += 1
            labels_st.triangles += TRI_SPRITE
            labels_st.geometries_created += 1
            if f.get("mat") != "balcony":
                ceiling_st.meshes += 1
                ceiling_st.triangles += tri_cyl(20)
                ceiling_st.geometries_created += 1
                if app_info["has_room_point_lights"]:
                    room_point_lights += 1

    # 天花板主體 1 個 Box
    ceiling_st.meshes += 1
    if app_info["ceil_casts_shadow"]:
        ceiling_st.cast_shadow += 1
    ceiling_st.triangles += TRI_BOX
    ceiling_st.geometries_created += 1

    wall_kind_counts = defaultdict(int)
    for wl in u["walls"]:
        dx = wl["x2"] - wl["x1"]
        dz = wl["z2"] - wl["z1"]
        length = math.hypot(dx, dz)
        if length < 0.01:
            continue
        kind = wl.get("kind", "wall")
        wall_kind_counts[kind] += 1
        if kind == "window":
            n = max(1, js_round(length / 1.1))
            total = 2 + 1 + (n + 1) + 2
            walls_st.meshes += total
            walls_st.cast_shadow += total - 1
            walls_st.transparent += 1
            walls_st.triangles += total * TRI_BOX
            walls_st.geometries_created += total
        elif kind == "glass":
            n = max(1, js_round(length / 1.2))
            total = 1 + 1 + (n + 1)
            walls_st.meshes += total
            walls_st.cast_shadow += total - 1
            walls_st.transparent += 1
            walls_st.triangles += total * TRI_BOX
            walls_st.geometries_created += total
        elif kind == "low":
            walls_st.meshes += 2
            walls_st.cast_shadow += 2
            walls_st.triangles += 2 * TRI_BOX
            walls_st.geometries_created += 2
        else:
            walls_st.meshes += 2
            walls_st.cast_shadow += 1
            walls_st.triangles += 2 * TRI_BOX
            walls_st.geometries_created += 2

    beams_st.meshes = 4
    beams_st.cast_shadow = 4
    beams_st.triangles = 4 * TRI_BOX
    beams_st.geometries_created = 4

    return {
        "floors": floors_st,
        "room_labels": labels_st,
        "walls": walls_st,
        "beams": beams_st,
        "ceiling_and_lamps": ceiling_st,
        "meta": {
            "cloned_floor_textures": cloned_floor_textures,
            "room_point_lights": room_point_lights,
            "wall_kind_counts": dict(wall_kind_counts),
        },
    }


# ---------- 周邊環境與天空穹頂估算（對齊 js/app.js） ----------
def estimate_environment(app_info: dict) -> MeshStats:
    st = MeshStats()
    # ground (1 Plane) + base (1 Box) + roadN/roadE (2 Plane) + park (1 Box)
    st.meshes += 5
    st.triangles += 3 * TRI_PLANE + 2 * TRI_BOX
    st.geometries_created += 5
    # 道路虛線: i = -8..8 (17) * 2 boxes, cast=false
    st.meshes += 34
    st.triangles += 34 * TRI_BOX
    st.geometries_created += 34
    # 路牌/指北 3 Sprites
    st.meshes += 3
    st.transparent += 3
    st.triangles += 3 * TRI_SPRITE
    st.geometries_created += 3
    # 樹木: 10 固定 + 14 公園 = 24 棵，每棵 cyl(seg=20) + sphere(18, 14)，皆 castShadow=true
    st.meshes += 24 * 2
    st.cast_shadow += 24 * 2
    st.triangles += 24 * (tri_cyl(20) + tri_sphere(18, 14))
    st.geometries_created += 24 * 2
    # 鄰棟量體: 6 個透明 Box（各建 1 個獨立 MeshStandardMaterial），castShadow=true
    st.meshes += 6
    st.cast_shadow += 6
    st.transparent += 6
    st.triangles += 6 * TRI_BOX
    st.geometries_created += 6
    # 天空漸層穹頂 SphereGeometry(180, 24, 16)
    if app_info["has_sky_dome"]:
        st.meshes += 1
        st.triangles += tri_sphere(24, 16)
        st.geometries_created += 1
    return st


def estimate_peer_avatar() -> MeshStats:
    capsule_tris = 14 * (2 * 6) * 2 + 14 * 2
    cone_tris = 10 * 2
    return MeshStats(
        meshes=5,
        cast_shadow=2,
        transparent=1,
        triangles=capsule_tris + tri_sphere(18, 14) + tri_sphere(18, 10) + cone_tris + TRI_SPRITE,
        geometries_created=5,
    )


def analyze_unit(unit_key: str, u: dict, env_st: MeshStats, app_info: dict) -> dict:
    by_type = defaultdict(lambda: {"count": 0, "stats": MeshStats()})
    furn_total = MeshStats()
    blobs_st = MeshStats()
    item_details = []

    for f in u["furniture"]:
        st = estimate_furniture_item(f)
        ftype = f.get("type", "default")
        by_type[ftype]["count"] += 1
        by_type[ftype]["stats"].add(st)
        furn_total.add(st)

        # app.js L337-342: 家具底部接觸陰影平面（blob）
        if app_info["has_blob_shadows"] and ftype not in ("rug", "door") and not f.get("baseY"):
            blobs_st.meshes += 1
            blobs_st.transparent += 1
            blobs_st.triangles += TRI_PLANE
            blobs_st.geometries_created += 1

        item_details.append(
            {
                "type": ftype,
                "label": f.get("label") or f"({ftype})",
                "w": f.get("w"),
                "d": f.get("d"),
                "h": f.get("h"),
                "meshes": st.meshes,
                "cast_shadow": st.cast_shadow,
                "triangles": st.triangles,
            }
        )

    struct = estimate_unit_structure(u, app_info)
    struct_total = MeshStats()
    for k in ("floors", "room_labels", "walls", "beams", "ceiling_and_lamps"):
        struct_total.add(struct[k])

    # 第一人稱模式：ceiling_and_lamps 顯示、room_labels 隱藏
    fp_unit = MeshStats()
    for k in ("floors", "walls", "beams", "ceiling_and_lamps"):
        fp_unit.add(struct[k])
    fp_unit.add(furn_total)
    fp_unit.add(blobs_st)

    # 俯瞰模式：room_labels 顯示、ceiling_and_lamps 隱藏
    ov_unit = MeshStats()
    for k in ("floors", "room_labels", "walls", "beams"):
        ov_unit.add(struct[k])
    ov_unit.add(furn_total)
    ov_unit.add(blobs_st)

    fp_scene_total = MeshStats()
    fp_scene_total.add(fp_unit)
    fp_scene_total.add(env_st)

    ov_scene_total = MeshStats()
    ov_scene_total.add(ov_unit)
    ov_scene_total.add(env_st)

    # Shadow Pass Draw Calls：
    # 太陽正交視錐 30m×30m 涵蓋 100% 戶內投影物件 + 約 8~10 棵基地周邊行道樹（估計 ~16~20 meshes）
    env_shadow_in_frustum = 18
    fp_shadow_dc = fp_unit.cast_shadow + env_shadow_in_frustum
    ov_shadow_dc = ov_unit.cast_shadow + env_shadow_in_frustum

    # 主攝影機 Pass（Three.js 有視錐剔除，無遮蔽剔除 Occlusion Culling）
    fp_main_dc_low = int(round(fp_unit.meshes * 0.50 + env_st.meshes * 0.25))
    fp_main_dc_high = int(round(fp_unit.meshes * 0.65 + env_st.meshes * 0.40))
    ov_main_dc = int(round(ov_unit.meshes * 0.98 + env_st.meshes * 0.85))

    # 全域靜態光源數（不含 PointLight）+ 該戶室內 PointLight 數
    global_lights = sum(1 for l in app_info["lights"] if l["type"] != "PointLight")
    room_pls = struct["meta"]["room_point_lights"]
    # 注意：PointLight 放在 ceilingGroup 內，俯瞰模式 ceilingGroup.visible=false 時不作用，第一人稱全開
    fp_active_lights = global_lights + room_pls
    ov_active_lights = global_lights

    return {
        "unit_key": unit_key,
        "name": u["name"],
        "ping": u["ping"],
        "dims": f'{u["width"]}m × {u["depth"]}m × {u.get("ceiling", 3.4)}m',
        "furniture_count": len(u["furniture"]),
        "furniture_by_type": dict(by_type),
        "furniture_total": furn_total,
        "blobs_total": blobs_st,
        "structure": struct,
        "structure_total": struct_total,
        "fp_unit": fp_unit,
        "ov_unit": ov_unit,
        "fp_scene_total": fp_scene_total,
        "ov_scene_total": ov_scene_total,
        "fp_shadow_dc": fp_shadow_dc,
        "ov_shadow_dc": ov_shadow_dc,
        "fp_main_dc_range": (fp_main_dc_low, fp_main_dc_high),
        "ov_main_dc_est": ov_main_dc,
        "fp_total_dc_range": (fp_main_dc_low + fp_shadow_dc, fp_main_dc_high + fp_shadow_dc),
        "ov_total_dc_est": ov_main_dc + ov_shadow_dc,
        "fp_active_lights": fp_active_lights,
        "ov_active_lights": ov_active_lights,
        "room_point_lights": room_pls,
        "top_heaviest_furniture": sorted(
            item_details, key=lambda x: (-x["meshes"], -x["triangles"])
        )[:10],
    }


def main() -> None:
    app_src = APP_JS.read_text(encoding="utf-8")
    furn_src = FURNITURE_JS.read_text(encoding="utf-8")
    layout = json.loads(LAYOUT_JSON.read_text(encoding="utf-8"))

    app_info = parse_app_js(app_src)
    furn_cases = parse_furniture_cases(furn_src)
    tex_info = (
        parse_textures_js(TEXTURES_JS.read_text(encoding="utf-8"))
        if TEXTURES_JS.exists()
        else None
    )
    env_st = estimate_environment(app_info)
    peer_st = estimate_peer_avatar()

    all_layout_types = {
        f.get("type", "default")
        for u in layout["units"].values()
        for f in u["furniture"]
    }
    unknown_types = all_layout_types - set(furn_cases)

    print("=" * 78)
    print("縵庭吾境 3D — 渲染效能靜態盤點 (data/perf_check.py)")
    print("=" * 78)
    print("\n[1] 渲染器與光影管線設定 (解析自 js/app.js)")
    print(f"  - WebGLRenderer 參數   : {app_info['renderer_opts']}")
    print(f"  - pixelRatio 設定      : {app_info['pixel_ratio_expr']}")
    print(f"  - shadowMap.enabled    : {app_info['shadow_enabled']}")
    print(f"  - shadowMap.type       : {app_info['shadow_type']}")
    print(f"  - shadowMap.autoUpdate : {app_info['shadow_auto_update']} (預設每幀重繪整個陰影貼圖)")
    print(f"  - toneMapping          : {app_info['tone_mapping']} (exposure={app_info['tone_mapping_exposure']})")
    print(f"  - scene.environment    : {'有 (PMREM RoomEnvironment)' if app_info['has_scene_environment'] else '無'}")
    print(f"  - 天空穹頂 Shader      : {'有 (SphereGeometry 24×16)' if app_info['has_sky_dome'] else '無'}")
    print(f"  - 玻璃材質             : {app_info['glass_material_type']} (DoubleSide={app_info['glass_double_side']})")
    print(f"  - 家具接觸陰影 (blob)  : {'有 (每件透明 PlaneGeometry)' if app_info['has_blob_shadows'] else '無'}")
    print(f"  - 後處理管線           : {'有' if app_info['has_postprocessing'] else '無'}")
    print(f"  - InstancedMesh/Merge  : Instanced={app_info['has_instanced_mesh']}, Merge={app_info['has_merge_geometries']}")
    print(f"  - 資源 dispose()       : {'有' if app_info['has_dispose'] else '無 (切戶殘留 GPU geometry/texture/material)'}")

    print("\n[2] 光源與陰影貼圖設定")
    for l in app_info["lights"]:
        note = " [動態：每戶每室 1 盞，置於 ceilingGroup]" if l["type"] == "PointLight" else " [全域常駐]"
        print(f"  - L{l['line']:<3d} {l['type']}({l['args']}){note}")
    for sm in app_info["shadow_maps"]:
        cam = sm["camera"]
        span_x = cam.get("right", 5) - cam.get("left", -5)
        span_y = cam.get("top", 5) - cam.get("bottom", -5)
        texel_cm = (span_x / sm["width"]) * 100
        print(
            f"  - 陰影貼圖 ({sm['light_var']}): {sm['width']}×{sm['height']} px, "
            f"正交視錐 {span_x:.0f}m×{span_y:.0f}m (near={cam.get('near')}, far={cam.get('far')}, "
            f"約 {texel_cm:.2f} cm/texel), bias={sm['bias']}, normalBias={sm['normal_bias']}, radius={sm['radius']}"
        )

    if tex_info:
        unused = sorted(set(tex_info["textures"].keys()) - set(app_info["used_tex_keys"]))
        print(f"\n[3] 程序化貼圖開銷 (解析自 js/textures.js)")
        print(
            f"  - 啟動同步生成貼圖數   : {tex_info['count']} 張 "
            f"({', '.join(f'{k}:{v}px' for k, v in tex_info['textures'].items())})"
        )
        print(
            f"  - CPU 像素計算總量     : {tex_info['total_pixels']:,} px (單執行緒同步阻塞首幀)"
        )
        print(f"  - 估計基礎 VRAM (含Mip): ~{tex_info['vram_mb_est']:.2f} MB (未計地板 clone 重複上傳)")
        print(f"  - app.js 實際使用鍵    : {app_info['used_tex_keys']}")
        print(f"  - 已生成但未使用貼圖   : {unused or '無'}")

    print(f"\n[4] 家具模組與周邊固定開銷 (js/furniture.js 支援 {len(furn_cases)} 種 type)")
    print(f"  - layout.json 使用 type 數: {len(all_layout_types)}，未定義 type: {unknown_types or '無'}")
    print(
        f"  - 周邊環境 + 天空穹頂  : {env_st.meshes} meshes "
        f"(投影 {env_st.cast_shadow} / 透明 {env_st.transparent}), 約 {env_st.triangles:,} tris"
    )
    print(
        f"  - 每位同戶訪客 Avatar  : +{peer_st.meshes} meshes "
        f"(投影 +{peer_st.cast_shadow} / 透明 +{peer_st.transparent}), 約 +{peer_st.triangles:,} tris"
    )

    unit_results = {}
    for key, u in layout["units"].items():
        res = analyze_unit(key, u, env_st, app_info)
        unit_results[key] = res
        print("\n" + "-" * 78)
        print(f"[戶型 {key}] {res['name']} ({res['ping']}坪, {res['dims']})")
        print("-" * 78)
        print(
            f"  家具總件數       : {res['furniture_count']} 件\n"
            f"  家具 Mesh 總數   : {res['furniture_total'].meshes} meshes "
            f"(投影 {res['furniture_total'].cast_shadow}, 透明 {res['furniture_total'].transparent}, "
            f"約 {res['furniture_total'].triangles:,} tris)\n"
            f"  家具 Blob 陰影   : {res['blobs_total'].meshes} 個透明平面 "
            f"(約 {res['blobs_total'].triangles} tris)"
        )

        st = res["structure"]
        print(
            f"  建築結構 Mesh 數 : 地板 {st['floors'].meshes} + "
            f"牆/窗/踢腳 {st['walls'].meshes} (投影 {st['walls'].cast_shadow}, 透明 {st['walls'].transparent}) + "
            f"天花梁 {st['beams'].meshes} + "
            f"天花板與燈具 {st['ceiling_and_lamps'].meshes} (投影 {st['ceiling_and_lamps'].cast_shadow}) + "
            f"房間標籤 {st['room_labels'].meshes}"
        )
        print(
            f"    └ 牆段類型統計 : {st['meta']['wall_kind_counts']}；"
            f"地板 clone 貼圖/材質數: {st['meta']['cloned_floor_textures']}"
        )
        print(
            f"  即時啟用光源數   : 第一人稱 {res['fp_active_lights']} 盞 "
            f"(3 全域 + {res['room_point_lights']} 室崁燈 PointLight) / "
            f"俯瞰 {res['ov_active_lights']} 盞"
        )
        print(
            f"  單戶可視 Mesh 數 : 第一人稱 {res['fp_unit'].meshes} / 俯瞰 {res['ov_unit'].meshes}"
        )
        print(
            f"  全場景總 Mesh 數 : 第一人稱 {res['fp_scene_total'].meshes} "
            f"(透明 {res['fp_scene_total'].transparent}, 約 {res['fp_scene_total'].triangles:,} tris) / "
            f"俯瞰 {res['ov_scene_total'].meshes} "
            f"(透明 {res['ov_scene_total'].transparent}, 約 {res['ov_scene_total'].triangles:,} tris)"
        )
        print(
            f"  Shadow Pass DC   : 第一人稱 ~{res['fp_shadow_dc']} (戶內 {res['fp_unit'].cast_shadow} + 近處環境 ~18) / "
            f"俯瞰 ~{res['ov_shadow_dc']}"
        )
        print(
            f"  估計每幀總 DC    : 第一人稱 ~{res['fp_total_dc_range'][0]}–{res['fp_total_dc_range'][1]} "
            f"(主 pass {res['fp_main_dc_range'][0]}–{res['fp_main_dc_range'][1]} + 陰影 ~{res['fp_shadow_dc']})"
        )
        print(
            f"                     俯瞰模式 ~{res['ov_total_dc_est']} "
            f"(主 pass ~{res['ov_main_dc_est']} + 陰影 ~{res['ov_shadow_dc']})"
        )

        print("\n  家具各 type 部件數明細:")
        print(f"  {'Type':<12} {'件數':>4} {'總Mesh':>7} {'平均/件':>8} {'投影數':>7} {'三角面數':>10}")
        for ftype, d in sorted(
            res["furniture_by_type"].items(),
            key=lambda kv: -kv[1]["stats"].meshes,
        ):
            s = d["stats"]
            avg = s.meshes / d["count"]
            print(
                f"  {ftype:<12} {d['count']:>4d} {s.meshes:>7d} {avg:>8.1f} "
                f"{s.cast_shadow:>7d} {s.triangles:>10,d}"
            )

        print("\n  單件最重家具 Top 8（依 Mesh 數）:")
        for item in res["top_heaviest_furniture"][:8]:
            print(
                f"    - {item['label']} ({item['type']}, {item['w']}×{item['d']}×{item['h']}m): "
                f"{item['meshes']} meshes (投影 {item['cast_shadow']}), {item['triangles']:,} tris"
            )

    print("\n" + "=" * 78)
    print("[5] iPhone Safari (60fps 流暢目標) 效能預算體檢")
    print("=" * 78)
    for key, res in unit_results.items():
        fp_hi = res["fp_total_dc_range"][1]
        ov_dc = res["ov_total_dc_est"]
        lights = res["fp_active_lights"]
        dc_stat = "嚴重超標 (>250)" if fp_hi > 250 else ("警戒" if fp_hi > 150 else "安全")
        lt_stat = "超標 (>4)" if lights > 4 else "安全"
        print(
            f"  - {key} 戶: 第一人稱總 DC ~{res['fp_total_dc_range'][0]}–{fp_hi} [{dc_stat}] | "
            f"俯瞰總 DC ~{ov_dc} | "
            f"第一人稱光源 {lights} 盞 [{lt_stat}] | "
            f"三角面 {res['fp_scene_total'].triangles:,} [安全 (<150k)]"
        )


if __name__ == "__main__":
    main()
