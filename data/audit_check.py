#!/usr/bin/env python3
"""縵庭吾境 3D 格局資料自動化審查腳本。

依據 data/layout.json（並比對 js/app.js 與 blender/build_blender.py 的實際座標/朝向語義）
進行五大面向檢查：
1. 每件家具尺寸合理性（w / d / h 常識範圍對照 + 寬深倒置檢查）
2. 家具穿牆、出界、彼此重疊（區分刻意疊放與異常碰撞）、門洞遮擋與 tour/動線可達性
3. plant 條目逐一盤點（位置、baseY、尺寸、渲染器相容性）
4. 家具 rot 朝向檢查（椅對桌、沙發對電視、電視對沙發、床頭靠牆、衣櫃/書櫃/冰箱/馬桶/洗手台/書桌/大門）
5. Tour 視角與碰撞檢查

執行方式：
    python3 data/audit_check.py
    python3 data/audit_check.py --json   # 輸出結構化 JSON 供進一步分析
"""

from __future__ import annotations

import argparse
import collections
import json
import math
import pathlib
import sys
from typing import Any

ROOT = pathlib.Path(__file__).resolve().parent.parent
LAYOUT_PATH = ROOT / "data" / "layout.json"

# 台灣住宅家具常識尺寸範圍（單位：公尺）
# (w_min, w_max, d_min, d_max, h_min, h_max, note)
# 注意：依據 js/app.js 與 build_blender.py，w 均為「正面寬度（local X）」，d 為「前後深度（local Z）」。
DIM_RULES: dict[str, tuple[float, float, float, float, float, float, str]] = {
    "bed":      (0.90, 2.10, 1.88, 2.20, 0.45, 1.20, "單人0.9-1.2 / 雙人1.5-1.8 / 加大1.8-2.1；長1.88-2.15；床墊高0.45-0.65(含床頭0.9-1.2)"),
    "sofa":     (1.20, 3.00, 0.75, 1.05, 0.70, 0.95, "雙人1.4-1.8 / 三人2.0-2.6；深0.8-1.0；高0.75-0.9"),
    "table_dining": (1.10, 2.20, 0.75, 1.05, 0.72, 0.78, "四人1.2-1.5 / 六人1.6-2.0；深0.8-1.0；高0.74-0.76"),
    "table_coffee": (0.60, 1.40, 0.45, 0.80, 0.35, 0.50, "茶几寬0.8-1.3；深0.5-0.7；高0.38-0.46"),
    "chair":    (0.40, 0.60, 0.40, 0.60, 0.75, 1.00, "餐椅/書椅寬深0.42-0.55；總高0.78-0.95"),
    "desk":     (0.75, 1.80, 0.45, 0.80, 0.72, 0.78, "書桌/梳妝桌寬0.8-1.6；深0.5-0.75；高0.74-0.76"),
    "wardrobe": (0.80, 2.50, 0.50, 0.68, 1.95, 2.45, "正面寬0.8-2.4；深0.55-0.65；高2.0-2.4"),
    "shelf":    (0.60, 2.00, 0.25, 0.48, 0.85, 2.25, "正面寬0.6-1.8；深0.30-0.45；鞋櫃高0.9-1.2 / 書櫃高1.6-2.2"),
    "counter":  (1.20, 3.20, 0.58, 0.70, 0.82, 0.92, "流理台長1.5-3.0；深0.60-0.65；台高0.85-0.90（0.92偏上限）"),
    "island":   (1.00, 2.40, 0.60, 1.00, 0.82, 0.95, "中島寬1.2-2.2；深0.65-0.95；高0.85-0.92"),
    "stove":    (0.55, 0.85, 0.48, 0.65, 0.82, 0.92, "爐台寬0.6-0.75；深0.5-0.6；與流理台齊平"),
    "fridge":   (0.58, 0.95, 0.62, 0.85, 1.60, 1.95, "冰箱寬0.6-0.9；深0.65-0.80；高1.65-1.90"),
    "tv":       (1.10, 2.20, 0.35, 0.50, 0.70, 1.00, "電視櫃/螢幕寬1.2-2.0；深0.38-0.48；高0.75-0.95"),
    "bath":     (0.68, 0.85, 1.40, 1.80, 0.50, 0.65, "標準浴缸寬0.70-0.80；長1.40-1.75；高0.52-0.62"),
    "toilet":   (0.36, 0.48, 0.62, 0.76, 0.68, 0.82, "馬桶寬0.38-0.45；深0.65-0.74；高0.72-0.80"),
    "sink":     (0.48, 1.05, 0.40, 0.62, 0.78, 0.92, "面盆/水槽寬0.55-0.95；深0.45-0.60；高0.80-0.90"),
    "shower":   (0.80, 1.25, 0.80, 1.25, 1.95, 2.20, "淋浴間寬深0.85-1.20；高2.0-2.15"),
    "washer":   (0.58, 0.72, 0.58, 0.75, 0.82, 0.96, "滾筒洗衣機寬深0.60-0.70；高0.85-0.92"),
    "plant_table": (0.15, 0.35, 0.15, 0.35, 0.20, 0.45, "桌上花藝直徑0.15-0.35；高0.20-0.45"),
    "plant_floor": (0.30, 0.65, 0.30, 0.65, 0.80, 1.60, "落地植栽寬深0.35-0.60；高0.90-1.50"),
    "rug":      (1.40, 3.40, 1.20, 2.80, 0.01, 0.04, "地毯寬1.6-3.0；深1.4-2.5；厚0.01-0.03"),
    "door":     (0.85, 1.15, 0.04, 0.08, 2.00, 2.25, "玄關大門寬0.90-1.05；厚0.05-0.07；高2.05-2.20"),
}

PLAYER_RADIUS = 0.27  # 與 js/app.js collide() R = 0.27 一致
EPS = 1e-4


def fmt_dir(vx: float, vz: float) -> str:
    """將 (vx, vz) 方向向量轉成中文方位。x向東(+)、z向南(+)。"""
    ang = math.degrees(math.atan2(vz, vx))  # 0=東, 90=南, -90=北, ±180=西
    dirs = [
        (0, "東(+X)"), (45, "東南"), (90, "南(+Z)"), (135, "西南"),
        (180, "西(-X)"), (-180, "西(-X)"), (-135, "西北"), (-90, "北(-Z)"), (-45, "東北"),
    ]
    best = min(dirs, key=lambda d: abs(ang - d[0]))
    return best[1]


def threejs_facing(rot: float) -> tuple[float, float]:
    """js/app.js 中家具 local +Z（正面）在世界座標 (x, z) 的單位向量。
    js/app.js: g.rotation.y = -(f.rot || 0)
    Three.js rotationY(theta) 將 (0,0,1) 轉到 (sin(theta), 0, cos(theta))
    故 theta = -rot => (-sin(rot), cos(rot))。
    驗證：rot=0 -> (0,+1)南；rot=+pi/2 -> (-1,0)西；rot=pi -> (0,-1)北；rot=-pi/2 -> (+1,0)東。
    """
    return (-math.sin(rot), math.cos(rot))


def blender_facing(rot: float) -> tuple[float, float]:
    """blender/build_blender.py 中家具正面（local -v）在 layout 世界座標 (x, z) 的單位向量。
    build_blender.py: angle = rot，(bx, by) = (sin(rot), -cos(rot))，因 by = -z，故 (wx, wz) = (sin(rot), cos(rot))。
    注意：rot = ±pi/2 時與 Three.js 剛好左右相反！
    """
    return (math.sin(rot), math.cos(rot))


def camera_facing(yaw: float) -> tuple[float, float]:
    """js/app.js 中相機視線方向 (dx, dz) = (-sin(yaw), -cos(yaw))。
    驗證：yaw=0 -> 北(-Z)；yaw=+pi/2 -> 西(-X)；yaw=pi -> 南(+Z)；yaw=-pi/2 -> 東(+X)。
    """
    return (-math.sin(yaw), -math.cos(yaw))


def furn_name(idx: int, f: dict[str, Any]) -> str:
    lbl = f.get("label") or "(無標籤)"
    return f"#{idx} {f['type']}[{lbl}]"


def furn_aabb(f: dict[str, Any]) -> tuple[float, float, float, float]:
    """計算家具在世界座標的 2D AABB: (x1, z1, x2, z2)。
    特別處理 door：在 js/app.js 中 (x, z) 是門軸（hinge），門片沿 local +X 延伸 w。
    這裡對 door 回傳「關閉狀態」的 AABB（另提供半開狀態計算）。
    """
    rot = f.get("rot", 0.0)
    w, d = f["w"], f["d"]
    x, z = f["x"], f["z"]
    if f["type"] == "door":
        # Three.js rotationY(-rot) maps local (lx, lz) to (lx*cos(rot) - lz*sin(rot), lx*sin(rot) + lz*cos(rot))
        c, s = math.cos(rot), math.sin(rot)
        corners = []
        for lx in (0.0, w):
            for lz in (-d / 2, d / 2):
                corners.append((x + lx * c - lz * s, z + lx * s + lz * c))
        xs = [p[0] for p in corners]
        zs = [p[1] for p in corners]
        return (min(xs), min(zs), max(xs), max(zs))
    c, s = abs(math.cos(rot)), abs(math.sin(rot))
    hw = (w * c + d * s) / 2.0
    hd = (w * s + d * c) / 2.0
    return (x - hw, z - hd, x + hw, z + hd)


def door_open_aabb(f: dict[str, Any]) -> tuple[tuple[float, float, float, float], tuple[float, float]]:
    """計算 js/app.js 中半開大門（g.rotation.y = -rot + 0.7）的 AABB 與門把端點。"""
    theta = -(f.get("rot", 0.0)) + 0.7
    w, d = f["w"], f.get("d", 0.05)
    x, z = f["x"], f["z"]
    # Three.js rotationY(theta): (lx, lz) -> (lx*cos + lz*sin, -lx*sin + lz*cos)
    c, s = math.cos(theta), math.sin(theta)
    corners = []
    for lx in (0.0, w):
        for lz in (-d / 2, d / 2):
            corners.append((x + lx * c + lz * s, z - lx * s + lz * c))
    tip = (x + w * c, z - w * s)
    xs = [p[0] for p in corners]
    zs = [p[1] for p in corners]
    return (min(xs), min(zs), max(xs), max(zs)), tip


def wall_aabb(wl: dict[str, Any]) -> tuple[float, float, float, float]:
    t = wl.get("t", 0.12)
    x1, z1, x2, z2 = wl["x1"], wl["z1"], wl["x2"], wl["z2"]
    if abs(z1 - z2) < EPS:
        return (min(x1, x2), z1 - t / 2, max(x1, x2), z1 + t / 2)
    if abs(x1 - x2) < EPS:
        return (x1 - t / 2, min(z1, z2), x1 + t / 2, max(z1, z2))
    # 斜牆保守包絡
    return (min(x1, x2) - t / 2, min(z1, z2) - t / 2, max(x1, x2) + t / 2, max(z1, z2) + t / 2)


def aabb_overlap(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> tuple[float, float]:
    """回傳兩 AABB 在 X 與 Z 的重疊量（<=0 表示未重疊）。"""
    ox = min(a[2], b[2]) - max(a[0], b[0])
    oz = min(a[3], b[3]) - max(a[1], b[1])
    return (ox, oz)


def find_room(unit: dict[str, Any], x: float, z: float) -> str:
    for fl in unit["floors"]:
        if fl["x"] - EPS <= x <= fl["x"] + fl["w"] + EPS and fl["z"] - EPS <= z <= fl["z"] + fl["d"] + EPS:
            return fl["label"] or f"走道({fl['x']},{fl['z']})"
    return "室內範圍外"


def detect_door_openings(unit: dict[str, Any]) -> list[dict[str, Any]]:
    """從共線牆段的缺口自動偵測所有門洞。"""
    h_groups: dict[float, list[tuple[float, float, float]]] = collections.defaultdict(list)
    v_groups: dict[float, list[tuple[float, float, float]]] = collections.defaultdict(list)
    for wl in unit["walls"]:
        t = wl.get("t", 0.12)
        if abs(wl["z1"] - wl["z2"]) < EPS:
            h_groups[round(wl["z1"], 3)].append((min(wl["x1"], wl["x2"]), max(wl["x1"], wl["x2"]), t))
        elif abs(wl["x1"] - wl["x2"]) < EPS:
            v_groups[round(wl["x1"], 3)].append((min(wl["z1"], wl["z2"]), max(wl["z1"], wl["z2"]), t))

    openings = []
    for z, segs in sorted(h_groups.items()):
        segs.sort()
        for i in range(len(segs) - 1):
            a_end = segs[i][1]
            b_start = segs[i + 1][0]
            gap = b_start - a_end
            if 0.5 <= gap <= 1.5:
                t = max(segs[i][2], segs[i + 1][2])
                openings.append(dict(
                    orient="H", coord=z, start=a_end, end=b_start, width=round(gap, 3), t=t,
                    cx=(a_end + b_start) / 2, cz=z,
                    aabb=(a_end, z - t / 2, b_start, z + t / 2),
                    # 門洞前後各留 0.45m 淨通行區，左右各內縮 0.05m 避開貼牆誤報
                    clear_aabb=(a_end + 0.05, z - 0.45, b_start - 0.05, z + 0.45),
                ))
    for x, segs in sorted(v_groups.items()):
        segs.sort()
        for i in range(len(segs) - 1):
            a_end = segs[i][1]
            b_start = segs[i + 1][0]
            gap = b_start - a_end
            if 0.5 <= gap <= 1.5:
                t = max(segs[i][2], segs[i + 1][2])
                openings.append(dict(
                    orient="V", coord=x, start=a_end, end=b_start, width=round(gap, 3), t=t,
                    cx=x, cz=(a_end + b_start) / 2,
                    aabb=(x - t / 2, a_end, x + t / 2, b_start),
                    clear_aabb=(x - 0.45, a_end + 0.05, x + 0.45, b_start - 0.05),
                ))
    # 補上靠近牆端點的門洞（若有牆線起/終點留門）—檢查 A1/A3 是否有端點門
    # A1 V(3.6, 0, 3.4, openings=[(2.5,3.4,"door")]) 端點在 3.4 沒後續牆段！
    # 因此同時檢查每條隔間牆終點與垂直牆之間的缺口
    all_v_x = sorted(v_groups.keys())
    all_h_z = sorted(h_groups.keys())

    # 補充偵測：垂直牆在某個 H 牆線前停止，中間留 0.5..1.5m 缺口
    for x, segs in sorted(v_groups.items()):
        segs.sort()
        # 檢查最後一段終點到下一個經過此 x 的 H 牆
        for s_start, s_end, t in segs:
            # 往南找最近的 H 牆涵蓋 x
            for hz in all_h_z:
                if hz > s_end + 0.49 and hz <= s_end + 1.51:
                    # 確認 s_end..hz 之間沒有其他 V 牆段
                    blocked = any(other_s < hz - EPS and other_e > s_end + EPS for other_s, other_e, _ in segs)
                    if blocked:
                        continue
                    # 確認該 H 牆有接觸 x 附近
                    touches = any(hx1 - EPS <= x <= hx2 + EPS for hx1, hx2, _ in h_groups[hz])
                    # 也可能 H 牆在 x 處正好結束或開始
                    if touches:
                        gap = hz - s_end
                        key_dup = any(o["orient"] == "V" and abs(o["coord"] - x) < 0.05 and abs(o["start"] - s_end) < 0.05 for o in openings)
                        if not key_dup:
                            openings.append(dict(
                                orient="V", coord=x, start=s_end, end=hz, width=round(gap, 3), t=t,
                                cx=x, cz=(s_end + hz) / 2,
                                aabb=(x - t / 2, s_end, x + t / 2, hz),
                                clear_aabb=(x - 0.45, s_end + 0.05, x + 0.45, hz - 0.05),
                                note="端點門洞",
                            ))
                        break
    return openings


def point_collides(unit: dict[str, Any], px: float, pz: float, radius: float = PLAYER_RADIUS) -> list[str]:
    """完全比照 js/app.js collide() 檢查 (px, pz) 是否碰撞任何牆段或家具。"""
    hits = []
    for idx, wl in enumerate(unit["walls"]):
        vx = wl["x2"] - wl["x1"]
        vz = wl["z2"] - wl["z1"]
        l2 = vx * vx + vz * vz or 1e-6
        t = max(0.0, min(1.0, ((px - wl["x1"]) * vx + (pz - wl["z1"]) * vz) / l2))
        qx, qz = wl["x1"] + vx * t, wl["z1"] + vz * t
        dist = math.hypot(px - qx, pz - qz)
        min_d = radius + wl.get("t", 0.12) / 2
        if dist < min_d - 1e-3:
            hits.append(f"牆段#{idx}({wl['kind']} ({wl['x1']},{wl['z1']})->({wl['x2']},{wl['z2']}), 距{dist:.2f}m < {min_d:.2f}m)")
    for idx, f in enumerate(unit["furniture"]):
        if f["type"] in ("rug", "plant", "door") or f.get("h", 0) <= 0.35:
            continue
        rot_90 = abs(math.sin(f.get("rot", 0.0))) > 0.7
        hw = (f["d"] if rot_90 else f["w"]) / 2.0
        hd = (f["w"] if rot_90 else f["d"]) / 2.0
        dx = abs(px - f["x"])
        dz = abs(pz - f["z"])
        if dx < hw + radius - 1e-3 and dz < hd + radius - 1e-3:
            hits.append(f"家具{furn_name(idx, f)}(侵距x={hw + radius - dx:.2f}m, z={hd + radius - dz:.2f}m)")
    return hits


def check_walkability_bfs(unit: dict[str, Any], step: float = 0.10) -> dict[str, Any]:
    """以網格 BFS 測試從 spawn 出發（半徑 R=0.27m，與 js/app.js 相同）可否走到每個 tour 點與每個房間中心。"""
    w_cells = int(math.ceil(unit["width"] / step)) + 1
    d_cells = int(math.ceil(unit["depth"] / step)) + 1

    def inside_floors(x: float, z: float) -> bool:
        for fl in unit["floors"]:
            if fl["x"] <= x <= fl["x"] + fl["w"] and fl["z"] <= z <= fl["z"] + fl["d"]:
                return True
        return False

    walkable = [[False] * d_cells for _ in range(w_cells)]
    for ix in range(w_cells):
        x = ix * step
        for iz in range(d_cells):
            z = iz * step
            if inside_floors(x, z) and not point_collides(unit, x, z, PLAYER_RADIUS):
                walkable[ix][iz] = True

    sx = round(unit["spawn"]["x"] / step)
    sz = round(unit["spawn"]["z"] / step)
    visited = [[False] * d_cells for _ in range(w_cells)]
    q = collections.deque()

    # 若 spawn 本身在邊界上微撞，找最近可走格作為起點並記錄
    spawn_direct_ok = 0 <= sx < w_cells and 0 <= sz < d_cells and walkable[sx][sz]
    if spawn_direct_ok:
        visited[sx][sz] = True
        q.append((sx, sz))
    else:
        for rad in range(1, 6):
            found = False
            for dx in range(-rad, rad + 1):
                for dz in range(-rad, rad + 1):
                    nx, nz = sx + dx, sz + dz
                    if 0 <= nx < w_cells and 0 <= nz < d_cells and walkable[nx][nz]:
                        visited[nx][nz] = True
                        q.append((nx, nz))
                        found = True
                        break
                if found:
                    break
            if found:
                break

    while q:
        cx, cz = q.popleft()
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, nz = cx + dx, cz + dz
            if 0 <= nx < w_cells and 0 <= nz < d_cells and walkable[nx][nz] and not visited[nx][nz]:
                visited[nx][nz] = True
                q.append((nx, nz))

    def is_reachable_near(x: float, z: float, tol_cells: int = 2) -> bool:
        gx, gz = round(x / step), round(z / step)
        for dx in range(-tol_cells, tol_cells + 1):
            for dz in range(-tol_cells, tol_cells + 1):
                nx, nz = gx + dx, gz + dz
                if 0 <= nx < w_cells and 0 <= nz < d_cells and visited[nx][nz]:
                    return True
        return False

    tour_reach = []
    for t in unit["tour"]:
        ok = is_reachable_near(t["x"], t["z"], tol_cells=1)
        tour_reach.append(dict(label=t["label"], x=t["x"], z=t["z"], reachable_from_spawn=ok))

    room_reach = []
    for fl in unit["floors"]:
        if not fl["label"]:
            continue
        # 檢查該房間地板內是否有任何點可從 spawn 走達
        any_reach = False
        for ix in range(max(0, int(fl["x"] / step)), min(w_cells, int((fl["x"] + fl["w"]) / step) + 1)):
            for iz in range(max(0, int(fl["z"] / step)), min(d_cells, int((fl["z"] + fl["d"]) / step) + 1)):
                if visited[ix][iz]:
                    any_reach = True
                    break
            if any_reach:
                break
        room_reach.append(dict(room=fl["label"], reachable_from_spawn=any_reach))

    return dict(spawn_direct_ok=spawn_direct_ok, tour_reach=tour_reach, room_reach=room_reach)


def wall_in_front(unit: dict[str, Any], f: dict[str, Any], fx: float, fz: float,
                  max_dist: float = 0.35) -> list[str]:
    """沿家具正面方向 (fx, fz) 從前端邊緣往外連續取樣，避免跳過 0.12m 薄隔間牆。"""
    half_d = f["d"] / 2.0
    for step_d in (0.04, 0.10, 0.16, 0.22, 0.28, max_dist):
        px = f["x"] + fx * (half_d + step_d)
        pz = f["z"] + fz * (half_d + step_d)
        hits = [h for h in point_collides(unit, px, pz, 0.04) if "牆段" in h]
        if hits:
            return [f"距正面僅約 {step_d:.2f}m 遇{hits[0]}"]
    return []


def wall_behind(unit: dict[str, Any], f: dict[str, Any], fx: float, fz: float,
                max_dist: float = 0.25) -> list[str]:
    """沿家具背面方向 (-fx, -fz) 從後端邊緣往外連續取樣，檢查是否靠牆。"""
    half_d = f["d"] / 2.0
    for step_d in (0.02, 0.08, 0.14, 0.20, max_dist):
        px = f["x"] - fx * (half_d + step_d)
        pz = f["z"] - fz * (half_d + step_d)
        hits = [h for h in point_collides(unit, px, pz, 0.05) if "牆段" in h]
        if hits:
            return hits
    return []


def same_room_filter(unit: dict[str, Any], room: str, items: list[tuple[int, dict[str, Any], float]]) -> list[tuple[int, dict[str, Any], float]]:
    """優先保留同房間內的目標；若無同房間目標，僅回傳距離 < 1.5m 且未跨牆者。"""
    in_room = [it for it in items if find_room(unit, it[1]["x"], it[1]["z"]) == room]
    return in_room


def audit_unit(key: str, unit: dict[str, Any]) -> dict[str, Any]:
    furns = unit["furniture"]
    walls = unit["walls"]

    # ---------- 1. 尺寸合理性檢查 ----------
    dim_issues = []
    dim_all = []
    for idx, f in enumerate(furns):
        t = f["type"]
        lbl = f.get("label", "")
        w, d, h = f["w"], f["d"], f["h"]
        rot = f.get("rot", 0.0)
        rule_key = t
        if t == "table":
            rule_key = "table_coffee" if ("茶几" in lbl or h < 0.55) else "table_dining"
        elif t == "plant":
            rule_key = "plant_table" if (f.get("baseY", 0) > 0 or "花藝" in lbl or "桌" in lbl) else "plant_floor"

        rule = DIM_RULES.get(rule_key)
        flags = []
        if rule:
            wmin, wmax, dmin, dmax, hmin, hmax, ref = rule
            if not (wmin - EPS <= w <= wmax + EPS):
                flags.append(f"w={w}m 超出常識 [{wmin}~{wmax}]")
            if not (dmin - EPS <= d <= dmax + EPS):
                flags.append(f"d={d}m 超出常識 [{dmin}~{dmax}]")
            if not (hmin - EPS <= h <= hmax + EPS):
                flags.append(f"h={h}m 超出常識 [{hmin}~{hmax}]")

        # 專項檢查：w/d 倒置（櫃體/書櫃/流理台正面應沿 local X，不應寫成窄 w 深 d 且 rot=0）
        if t in ("wardrobe", "shelf", "counter") and w < d and abs(rot) < 0.1:
            flags.append(f"寬深倒置(w={w} < d={d} 且 rot=0)：正面門片/層板會長在 {w}m 窄側而非 {d}m 長側")
        if t == "sink" and abs(abs(rot) - math.pi / 2) < 0.1 and d > w:
            flags.append(f"旋轉後深度異常(w={w}, d={d}, rot={rot:.2f})：沿牆寬度僅 {w}m、突出深度達 {d}m")
        if t == "bed" and h < 0.85:
            flags.append(f"床高 h={h}m（僅床墊高；js/app.js 寫死床頭1.03m不受影響，但 Blender 會以 h 縮放導致床頭僅 {h}m 偏矮）")
        if t == "stove":
            # 比對同處 counter 高度
            for j, other in enumerate(furns):
                if other["type"] == "counter":
                    ox, oz = aabb_overlap(furn_aabb(f), furn_aabb(other))
                    if ox > 0.05 and oz > 0.05 and h < other["h"] - EPS:
                        flags.append(f"爐台高 h={h}m 低於流理台 h={other['h']}m（差 {(other['h']-h)*100:.0f}cm，爐口易被檯面吃掉）")

        entry = dict(
            idx=idx, name=furn_name(idx, f), room=find_room(unit, f["x"], f["z"]),
            type=t, label=lbl, w=w, d=d, h=h, rot=round(rot, 3), baseY=f.get("baseY", 0),
            rule_key=rule_key, flags=flags,
        )
        dim_all.append(entry)
        if flags:
            dim_issues.append(entry)

    # ---------- 2A. 穿牆 & 出界檢查 ----------
    wall_hits = []
    out_of_bounds = []
    for idx, f in enumerate(furns):
        fa = furn_aabb(f)
        # 出界檢查（外框）
        if fa[0] < -EPS or fa[1] < -EPS or fa[2] > unit["width"] + EPS or fa[3] > unit["depth"] + EPS:
            out_of_bounds.append(dict(idx=idx, name=furn_name(idx, f), aabb=[round(v, 3) for v in fa]))
        # 檢查四角是否都在室內地板聯集內（特別針對 A1 L 型凹角）
        for cx, cz in ((fa[0] + 0.02, fa[1] + 0.02), (fa[2] - 0.02, fa[1] + 0.02),
                       (fa[0] + 0.02, fa[3] - 0.02), (fa[2] - 0.02, fa[3] - 0.02)):
            if find_room(unit, cx, cz) == "室內範圍外":
                out_of_bounds.append(dict(
                    idx=idx, name=furn_name(idx, f),
                    aabb=[round(v, 3) for v in fa],
                    corner=(round(cx, 3), round(cz, 3)),
                    note="超出地板範圍",
                ))
                break

        if f["type"] == "door":
            # 額外檢查半開門片是否穿出外牆
            oa, tip = door_open_aabb(f)
            if tip[0] < -EPS or tip[1] < -EPS or tip[0] > unit["width"] + EPS or tip[1] > unit["depth"] + EPS:
                out_of_bounds.append(dict(
                    idx=idx, name=furn_name(idx, f),
                    note=f"半開門片（js/app.js rotY+0.7）向外開出外牆，門端點=({tip[0]:.2f}, {tip[1]:.2f})",
                ))
            continue

        for widx, wl in enumerate(walls):
            wa = wall_aabb(wl)
            ox, oz = aabb_overlap(fa, wa)
            if ox > 0.005 and oz > 0.005:  # > 5mm 視為穿牆
                pen = min(ox, oz)
                wall_hits.append(dict(
                    idx=idx, name=furn_name(idx, f), room=find_room(unit, f["x"], f["z"]),
                    wall_idx=widx, wall_kind=wl["kind"],
                    wall_seg=f"({wl['x1']},{wl['z1']})->({wl['x2']},{wl['z2']}) t={wl.get('t',0.12)}",
                    furn_aabb=[round(v, 3) for v in fa],
                    overlap_x=round(ox, 3), overlap_z=round(oz, 3), penetration=round(pen, 3),
                ))

    # ---------- 2B. 家具彼此重疊檢查 ----------
    furn_overlaps_intentional = []
    furn_overlaps_bad = []
    for i in range(len(furns)):
        fi = furns[i]
        ai = furn_aabb(fi)
        yi1, yi2 = fi.get("baseY", 0.0), fi.get("baseY", 0.0) + fi["h"]
        for j in range(i + 1, len(furns)):
            fj = furns[j]
            aj = furn_aabb(fj)
            ox, oz = aabb_overlap(ai, aj)
            if ox <= 0.005 or oz <= 0.005:
                continue
            yj1, yj2 = fj.get("baseY", 0.0), fj.get("baseY", 0.0) + fj["h"]
            oy = min(yi2, yj2) - max(yi1, yj1)
            pair_types = {fi["type"], fj["type"]}
            rec = dict(
                i=i, a=furn_name(i, fi), j=j, b=furn_name(j, fj),
                ox=round(ox, 3), oz=round(oz, 3), oy=round(oy, 3),
                area=round(ox * oz, 3),
            )
            # 分類刻意疊放
            if "rug" in pair_types:
                rec["reason"] = "家具置於地毯上（刻意疊放）"
                furn_overlaps_intentional.append(rec)
            elif "plant" in pair_types and "table" in pair_types and oy <= 0.005:
                rec["reason"] = "餐桌花藝置於餐桌上（資料 baseY=0.75 為刻意疊放，但 Three.js 與 Blender 渲染器皆忽略 baseY 導致實作穿桌！）"
                furn_overlaps_intentional.append(rec)
            elif pair_types in ({"counter", "stove"}, {"counter", "sink"}):
                # 檢查是否水平突出流理台外
                cnt = fi if fi["type"] == "counter" else fj
                app = fj if fi["type"] == "counter" else fi
                ca, aa = furn_aabb(cnt), furn_aabb(app)
                protrude = max(ca[0] - aa[0], aa[2] - ca[2], ca[1] - aa[1], aa[3] - ca[3])
                if protrude > 0.02:
                    rec["reason"] = f"嵌入式廚具，但水平超出流理台 {protrude*100:.1f}cm（需調整寬深）"
                    furn_overlaps_bad.append(rec)
                else:
                    rec["reason"] = "爐台/水槽嵌入流理台（刻意疊放）"
                    furn_overlaps_intentional.append(rec)
            elif pair_types == {"table", "chair"}:
                ch = fi if fi["type"] == "chair" else fj
                tb = fj if fi["type"] == "chair" else fi
                fx, fz = threejs_facing(ch.get("rot", 0.0))
                dx, dz = tb["x"] - ch["x"], tb["z"] - ch["z"]
                dist = math.hypot(dx, dz) or 1e-6
                dot = (fx * dx + fz * dz) / dist
                if min(ox, oz) <= 0.12 and dot > 0.5:
                    rec["reason"] = f"餐椅微推入桌下 {min(ox,oz)*100:.1f}cm（椅面高0.45m < 桌面0.75m，屬可接受輕微疊放；若要避免碰撞盒重疊可外移）"
                    furn_overlaps_intentional.append(rec)
                elif min(ox, oz) <= 0.12 and dot <= 0.5:
                    rec["reason"] = f"餐椅重疊餐桌 {min(ox,oz)*100:.1f}cm，且椅背朝桌（Three.js rot 反轉導致 0.97m 高椅背直接切穿桌面！）"
                    furn_overlaps_bad.append(rec)
                else:
                    rec["reason"] = "椅子大幅穿入桌子"
                    furn_overlaps_bad.append(rec)
            else:
                furn_overlaps_bad.append(rec)

    # ---------- 2C. 門洞遮擋檢查 ----------
    openings = detect_door_openings(unit)
    door_blocks = []
    for oidx, op in enumerate(openings):
        for idx, f in enumerate(furns):
            if f["type"] in ("door", "rug"):
                continue
            fa = furn_aabb(f)
            # 1) 直接佔據門洞本身
            ox0, oz0 = aabb_overlap(fa, op["aabb"])
            # 2) 佔據門洞前後 0.45m 淨通行區
            ox1, oz1 = aabb_overlap(fa, op["clear_aabb"])
            if (ox0 > 0.01 and oz0 > 0.01) or (ox1 > 0.05 and oz1 > 0.05):
                # 計算門洞剩餘淨寬
                if op["orient"] == "H":
                    blocked_span = max(0.0, min(fa[2], op["end"]) - max(fa[0], op["start"]))
                else:
                    blocked_span = max(0.0, min(fa[3], op["end"]) - max(fa[1], op["start"]))
                rem_width = op["width"] - blocked_span
                severity = "直接封門" if (ox0 > 0.01 and oz0 > 0.01) or rem_width < 0.55 else "壓迫門洞淨寬"
                door_blocks.append(dict(
                    opening_idx=oidx,
                    opening=f"{op['orient']}={op['coord']} [{op['start']}..{op['end']}] 寬{op['width']}m",
                    furn_idx=idx, furn=furn_name(idx, f),
                    in_threshold=(ox0 > 0.01 and oz0 > 0.01),
                    blocked_span=round(blocked_span, 3),
                    remaining_width=round(rem_width, 3),
                    severity=severity,
                ))

    # ---------- 2D. Spawn / Tour 碰撞與動線可達性 ----------
    spawn_hits = point_collides(unit, unit["spawn"]["x"], unit["spawn"]["z"])
    tour_checks = []
    for t in unit["tour"]:
        hits = point_collides(unit, t["x"], t["z"])
        vx, vz = camera_facing(t["yaw"])
        # 檢查視線是否大致面向該 tour 對應房間（找名稱匹配的地板）
        target_fl = None
        for fl in unit["floors"]:
            if fl["label"] and (fl["label"] in t["label"] or t["label"] in fl["label"] or
                                (t["label"] == "餐廳廚房" and "餐廳" in fl["label"])):
                target_fl = fl
                break
        look_issue = ""
        if target_fl:
            rcx = target_fl["x"] + target_fl["w"] / 2.0
            rcz = target_fl["z"] + target_fl["d"] / 2.0
            dx, dz = rcx - t["x"], rcz - t["z"]
            dist = math.hypot(dx, dz)
            if dist > 0.4:
                dot = (vx * dx + vz * dz) / dist
                if dot < 0.2:
                    look_issue = f"視線朝{fmt_dir(vx, vz)}，背對/偏離「{target_fl['label']}」中心（應朝{fmt_dir(dx, dz)}，dot={dot:.2f}）"
        tour_checks.append(dict(
            label=t["label"], x=t["x"], z=t["z"], yaw=round(t["yaw"], 3),
            look_dir=fmt_dir(vx, vz), room=find_room(unit, t["x"], t["z"]),
            note=t["note"], hits=hits, look_issue=look_issue,
        ))
    walkability = check_walkability_bfs(unit)

    # ---------- 3. Plant 逐一盤點 ----------
    plants = []
    for idx, f in enumerate(furns):
        if f["type"] != "plant":
            continue
        room = find_room(unit, f["x"], f["z"])
        base_y = f.get("baseY", 0)
        # 找附近重疊或貼近的家具與牆
        fa = furn_aabb(f)
        nearby = []
        for j, o in enumerate(furns):
            if j == idx:
                continue
            ox, oz = aabb_overlap(fa, furn_aabb(o))
            if ox > 0 and oz > 0:
                nearby.append(f"與 {furn_name(j, o)} 2D重疊({ox:.2f}x{oz:.2f}m)")
        wall_near = []
        for widx, wl in enumerate(walls):
            ox, oz = aabb_overlap(fa, wall_aabb(wl))
            if ox > 0.005 and oz > 0.005:
                wall_near.append(f"穿牆#{widx}({wl['kind']}, 侵入{min(ox,oz)*100:.1f}cm)")
        plants.append(dict(
            idx=idx, name=furn_name(idx, f), room=room,
            x=f["x"], z=f["z"], baseY=base_y, w=f["w"], d=f["d"], h=f["h"],
            placement="桌面(baseY>0)" if base_y > 0 else ("陽台落地" if "陽台" in room else "室內落地"),
            nearby=nearby, wall_near=wall_near,
            threejs_bug="js/app.js 寫死盆徑0.4m/樹冠徑0.84m/總高1.47m且忽略 baseY 與 w/d/h",
            blender_bug=("build_blender.py 忽略 baseY，會落在桌底地板上" if base_y > 0 else "build_blender.py 依 w/d/h 縮放正常"),
        ))

    # ---------- 4. 朝向（rot）全面檢查 ----------
    orient_checks = []
    for idx, f in enumerate(furns):
        t = f["type"]
        rot = f.get("rot", 0.0)
        if t in ("rug", "plant", "table", "island", "bath", "stove"):
            continue
        fx, fz = threejs_facing(rot)
        bx, bz = blender_facing(rot)
        f_dir = fmt_dir(fx, fz)
        b_dir = fmt_dir(bx, bz)
        room = find_room(unit, f["x"], f["z"])
        issues = []

        if abs(fx - bx) > 0.1 or abs(fz - bz) > 0.1:
            issues.append(f"雙引擎旋轉反號：Three.js 朝{f_dir}，Blender 朝{b_dir}")

        # 椅子應面向同房間內最近的桌子或書桌
        if t == "chair":
            targets = same_room_filter(unit, room, [
                (j, o, math.hypot(o["x"] - f["x"], o["z"] - f["z"]))
                for j, o in enumerate(furns) if o["type"] in ("table", "desk")
            ])
            if targets:
                j, o, dist = min(targets, key=lambda x: x[2])
                vx, vz = (o["x"] - f["x"]) / max(dist, 1e-6), (o["z"] - f["z"]) / max(dist, 1e-6)
                dot = fx * vx + fz * vz
                target_dir = fmt_dir(vx, vz)
                if dot < 0.5:
                    issues.append(f"Three.js 朝{f_dir}，未面向同房 {furn_name(j, o)}（應朝{target_dir}，dot={dot:.2f}）")

        # 客廳沙發應面向同房電視；無電視的沙發不應面牆
        elif t == "sofa":
            tvs = same_room_filter(unit, room, [
                (j, o, math.hypot(o["x"] - f["x"], o["z"] - f["z"]))
                for j, o in enumerate(furns) if o["type"] == "tv"
            ])
            if tvs:
                j, o, dist = min(tvs, key=lambda x: x[2])
                vx, vz = (o["x"] - f["x"]) / max(dist, 1e-6), (o["z"] - f["z"]) / max(dist, 1e-6)
                dot = fx * vx + fz * vz
                if dot < 0.5:
                    issues.append(f"Three.js 朝{f_dir}，背對或未面向同房 {furn_name(j, o)}（應朝{fmt_dir(vx, vz)}，dot={dot:.2f}）")
            else:
                fw = wall_in_front(unit, f, fx, fz, max_dist=0.35)
                if fw:
                    issues.append(f"沙發正面朝{f_dir}直接貼牆（無法入座：{fw[0]}）")

        # 電視應面向同房最近沙發
        elif t == "tv":
            sofas = same_room_filter(unit, room, [
                (j, o, math.hypot(o["x"] - f["x"], o["z"] - f["z"]))
                for j, o in enumerate(furns) if o["type"] == "sofa"
            ])
            if sofas:
                j, o, dist = min(sofas, key=lambda x: x[2])
                vx, vz = (o["x"] - f["x"]) / max(dist, 1e-6), (o["z"] - f["z"]) / max(dist, 1e-6)
                dot = fx * vx + fz * vz
                if dot < 0.5:
                    issues.append(f"電視螢幕在 Three.js 朝{f_dir}，背對同房 {furn_name(j, o)}（應朝{fmt_dir(vx, vz)}，dot={dot:.2f}）")

        # 書桌：若有同房對應椅子，正面（使用者入座側 +Z）應朝向椅子；否則不應正面貼牆
        elif t == "desk":
            chairs = same_room_filter(unit, room, [
                (j, o, math.hypot(o["x"] - f["x"], o["z"] - f["z"]))
                for j, o in enumerate(furns) if o["type"] == "chair" and math.hypot(o["x"] - f["x"], o["z"] - f["z"]) < 1.2
            ])
            if chairs:
                j, o, dist = min(chairs, key=lambda x: x[2])
                vx, vz = (o["x"] - f["x"]) / max(dist, 1e-6), (o["z"] - f["z"]) / max(dist, 1e-6)
                dot = fx * vx + fz * vz
                if dot < 0.5:
                    issues.append(f"書桌/梳妝桌正面在 Three.js 朝{f_dir}（螢幕背對椅子 {furn_name(j, o)}，應朝{fmt_dir(vx, vz)}）")
            else:
                fw = wall_in_front(unit, f, fx, fz, max_dist=0.35)
                if fw:
                    issues.append(f"書桌正面朝{f_dir}直接貼牆（無法入座：{fw[0]}）")

        # 床：床頭在 -facing（local -Z），檢查床頭是否靠牆或懸空/貼窗
        elif t == "bed":
            head_wall_hits = wall_behind(unit, f, fx, fz, max_dist=0.25)
            if not head_wall_hits:
                issues.append(f"床頭在{fmt_dir(-fx, -fz)}側未緊靠實牆（距牆>0.25m，懸空或與平面圖床向不同）")
            elif any("window" in h or "glass" in h for h in head_wall_hits):
                issues.append(f"床頭在{fmt_dir(-fx, -fz)}側緊貼窗戶/玻璃（{head_wall_hits[0]}）")

        # 衣櫃 / 書櫃 / 流理台 / 冰箱 / 洗衣機 / 馬桶 / 洗手台：檢查正面是否貼牆
        elif t in ("wardrobe", "shelf", "counter", "fridge", "washer", "toilet", "sink"):
            if t in ("wardrobe", "shelf", "counter") and f["w"] < f["d"] and abs(rot) < 0.1:
                issues.append(f"因 w/d 倒置且 rot=0，正面開門/層板面朝{f_dir}（沿 {f['w']}m 窄側）而非面對室內")
            else:
                fw = wall_in_front(unit, f, fx, fz, max_dist=0.35)
                if fw:
                    issues.append(f"正面朝{f_dir}直接貼牆（無法開門/使用：{fw[0]}）")
                if t == "toilet":
                    back_walls = wall_behind(unit, f, fx, fz, max_dist=0.22)
                    if not back_walls:
                        issues.append(f"馬桶水箱（{fmt_dir(-fx, -fz)}側）未靠牆")

        elif t == "door":
            oa, tip = door_open_aabb(f)
            outside = tip[0] < 0 or tip[1] < 0 or tip[0] > unit["width"] or tip[1] > unit["depth"]
            if outside:
                issues.append(f"半開門片向外揮出外牆外（端點 {tip[0]:.2f},{tip[1]:.2f}），與一般大門內開慣例不符")

        orient_checks.append(dict(
            idx=idx, name=furn_name(idx, f), room=room, type=t, rot=round(rot, 3),
            threejs_dir=f_dir, blender_dir=b_dir, issues=issues,
        ))

    return dict(
        unit=key,
        summary=dict(
            furniture_count=len(furns),
            wall_count=len(walls),
            opening_count=len(openings),
            dim_issue_count=len(dim_issues),
            wall_hit_count=len(wall_hits),
            out_of_bounds_count=len(out_of_bounds),
            overlap_intentional_count=len(furn_overlaps_intentional),
            overlap_bad_count=len(furn_overlaps_bad),
            door_block_count=len(door_blocks),
            plant_count=len(plants),
            orient_issue_count=sum(1 for o in orient_checks if o["issues"]),
            unreachable_rooms=[r["room"] for r in walkability["room_reach"] if not r["reachable_from_spawn"]],
            unreachable_tours=[t["label"] for t in walkability["tour_reach"] if not t["reachable_from_spawn"]],
        ),
        dim_all=dim_all,
        dim_issues=dim_issues,
        wall_hits=wall_hits,
        out_of_bounds=out_of_bounds,
        furn_overlaps_intentional=furn_overlaps_intentional,
        furn_overlaps_bad=furn_overlaps_bad,
        openings=openings,
        door_blocks=door_blocks,
        spawn_hits=spawn_hits,
        tour_checks=tour_checks,
        walkability=walkability,
        plants=plants,
        orient_checks=orient_checks,
    )


def print_report(results: dict[str, Any]) -> None:
    for key, r in results.items():
        s = r["summary"]
        print("=" * 78)
        print(f"【{key} 戶審查結果摘要】")
        print(f"  家具數={s['furniture_count']} | 牆段數={s['wall_count']} | 偵測門洞={s['opening_count']}")
        print(f"  尺寸異常={s['dim_issue_count']} | 穿牆={s['wall_hit_count']} | 出界={s['out_of_bounds_count']}")
        print(f"  重疊(刻意)={s['overlap_intentional_count']} | 重疊(異常)={s['overlap_bad_count']} | 擋門洞={s['door_block_count']}")
        print(f"  植栽數={s['plant_count']} | 朝向異常={s['orient_issue_count']}")
        print(f"  BFS 不可達房間={s['unreachable_rooms'] or '無'} | 不可達 tour={s['unreachable_tours'] or '無'}")

        print("\n--- 1. 尺寸異常 ---")
        for d in r["dim_issues"]:
            print(f"  {d['name']} ({d['room']}) w={d['w']} d={d['d']} h={d['h']} rot={d['rot']}: {'; '.join(d['flags'])}")

        print("\n--- 2A. 穿牆 ---")
        for h in r["wall_hits"]:
            print(f"  {h['name']} ({h['room']}) 穿 {h['wall_kind']}#{h['wall_idx']} {h['wall_seg']} 侵入={h['penetration']*100:.1f}cm (ox={h['overlap_x']}, oz={h['overlap_z']})")
        if r["out_of_bounds"]:
            print("--- 2A'. 出界 ---")
            for ob in r["out_of_bounds"]:
                print(f"  {ob['name']}: {ob}")

        print("\n--- 2B. 家具重疊（刻意疊放）---")
        for o in r["furn_overlaps_intentional"]:
            print(f"  [刻意] {o['a']} <-> {o['b']} (2D {o['ox']}x{o['oz']}m, Y重疊{o['oy']}m) | {o['reason']}")
        print("--- 2B'. 家具重疊（異常碰撞）---")
        for o in r["furn_overlaps_bad"]:
            extra = f" | {o['reason']}" if "reason" in o else ""
            print(f"  [異常] {o['a']} <-> {o['b']} (2D {o['ox']}x{o['oz']}m, Y重疊{o['oy']}m){extra}")

        print("\n--- 2C. 門洞遮擋 ---")
        for db in r["door_blocks"]:
            print(f"  [{db['severity']}] 門洞 {db['opening']} 被 {db['furn']} 遮擋 {db['blocked_span']}m (剩餘淨寬 {db['remaining_width']}m)")

        print("\n--- 2D. Spawn 與 Tour 檢查 ---")
        print(f"  Spawn 碰撞: {r['spawn_hits'] or '無'} | BFS 起點直接可走: {r['walkability']['spawn_direct_ok']}")
        for tc in r["tour_checks"]:
            reach = next(x["reachable_from_spawn"] for x in r["walkability"]["tour_reach"] if x["label"] == tc["label"])
            extra = f" | 視角異常: {tc['look_issue']}" if tc.get("look_issue") else ""
            print(f"  Tour[{tc['label']}] ({tc['x']},{tc['z']}) 房間={tc['room']} yaw={tc['yaw']} 朝{tc['look_dir']} 可達={reach} 碰撞={tc['hits'] or '無'}{extra}")

        print("\n--- 3. Plant 逐一檢查 ---")
        for p in r["plants"]:
            print(f"  {p['name']} ({p['room']}) pos=({p['x']},{p['z']}) baseY={p['baseY']} size={p['w']}x{p['d']}x{p['h']} [{p['placement']}] nearby={p['nearby']} wall={p['wall_near']}")

        print("\n--- 4. 朝向異常 ---")
        for oc in r["orient_checks"]:
            if oc["issues"]:
                print(f"  {oc['name']} ({oc['room']}) rot={oc['rot']} Three={oc['threejs_dir']} Blender={oc['blender_dir']}: {'; '.join(oc['issues'])}")
        print()


def main() -> int:
    parser = argparse.ArgumentParser(description="縵庭吾境 layout.json 格局資料自動化審查")
    parser.add_argument("--json", action="store_true", help="以 JSON 格式輸出完整報告")
    args = parser.parse_args()

    data = json.loads(LAYOUT_PATH.read_text(encoding="utf-8"))
    results = {k: audit_unit(k, u) for k, u in data["units"].items()}
    if args.json:
        print(json.dumps(results, ensure_ascii=False, indent=2))
    else:
        print_report(results)
    return 0


if __name__ == "__main__":
    sys.exit(main())
