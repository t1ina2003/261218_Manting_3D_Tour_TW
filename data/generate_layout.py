#!/usr/bin/env python3
"""依縵庭吾境 A3/A1 傢俱配置參考圖，產生參數化格局資料 layout.json。
座標：公尺，x 向東、z 向南，原點在該戶西北角。yaw 0 = 面向北(-z)，PI/2 = 面向西。
尺寸為圖面比例推估：A3 外框 8.2x7.0m（室內約57.4㎡≈17.4坪，對主建物+陽台17.30坪）
A1 主體 8.8x8.2m + 東南玄關翼（室內約76㎡≈23坪，對主建物+陽台23.34坪）。
Claude 判讀了格局圖但寫入核准未成立，由 Muse 依其尺寸判讀接手建檔。
"""
import json, math, pathlib

def H(z, x1, x2, kind="wall", t=0.15, openings=()):
    """水平牆（沿 x），openings=[(a,b,kind)] kind 可為 window/glass/door(缺口)"""
    segs, cur = [], x1
    for a, b, k in sorted(openings):
        if a > cur: segs.append(dict(x1=cur, z1=z, x2=a, z2=z, h=3.4, t=t, kind=kind))
        if k == "door": segs.append(dict(x1=a, z1=z, x2=b, z2=z, h=1.25, y0=2.15, t=t, kind="wall"))  # 門楣
        else: segs.append(dict(x1=a, z1=z, x2=b, z2=z, h=3.4, t=t, kind=k))
        cur = max(cur, b)
    if cur < x2: segs.append(dict(x1=cur, z1=z, x2=x2, z2=z, h=3.4, t=t, kind=kind))
    return segs

def V(x, z1, z2, kind="wall", t=0.15, openings=()):
    segs, cur = [], z1
    for a, b, k in sorted(openings):
        if a > cur: segs.append(dict(x1=x, z1=cur, x2=x, z2=a, h=3.4, t=t, kind=kind))
        if k == "door": segs.append(dict(x1=x, z1=a, x2=x, z2=b, h=1.25, y0=2.15, t=t, kind="wall"))
        else: segs.append(dict(x1=x, z1=a, x2=x, z2=b, h=3.4, t=t, kind=k))
        cur = max(cur, b)
    if cur < z2: segs.append(dict(x1=x, z1=cur, x2=x, z2=z2, h=3.4, t=t, kind=kind))
    return segs

def F(type, x, z, w, d, h, color, rot=0, label="", baseY=0):
    d_ = dict(type=type, x=x, z=z, rot=rot, w=w, d=d, h=h, color=color, label=label)
    if baseY: d_["baseY"] = baseY
    return d_

def FL(x, z, w, d, mat, label):
    return dict(x=x, z=z, w=w, d=d, mat=mat, label=label)

WOOD, CREAM, SAGE, TERRA, GREY = "#C4A57F", "#C4A57F", "#7C9466", "#A8673E", "#BFC3C5"
R90 = math.pi / 2

# ---------------- A3 ----------------
a3_walls = []
a3_walls += H(0, 0, 8.2, openings=[(0.2, 2.2, "glass"), (2.9, 4.7, "window"), (5.9, 7.9, "window")])       # 北牆
a3_walls += H(7.0, 0, 8.2, openings=[(3.0, 3.95, "door"), (4.4, 6.0, "glass"), (0.5, 1.9, "window")])     # 南牆（玄關門）
a3_walls += V(0, 0, 7.0, openings=[(0.2, 1.5, "glass"), (2.1, 3.5, "window"), (5.0, 6.4, "window")])      # 西牆
a3_walls += V(8.2, 0, 7.0, openings=[(0.6, 2.1, "window"), (3.6, 4.3, "window"), (5.6, 6.3, "window")])    # 東牆
a3_walls += H(1.7, 0, 2.6, t=0.12, openings=[(1.4, 2.3, "door")])                                          # 陽台/次臥
a3_walls += V(2.6, 0, 1.7, t=0.12, openings=[(0.4, 1.3, "window")])  # 陽台/餐廳隔間
a3_walls += V(2.6, 1.7, 7.0, t=0.12, openings=[(3.5, 4.4, "door"), (6.0, 6.85, "door")])                    # 西側房間隔間
a3_walls += H(4.3, 0, 2.6, t=0.12)                                                                          # 次臥/書房
a3_walls += V(5.4, 0, 3.2, t=0.12, openings=[(2.2, 3.1, "door")])                                          # 主臥隔間
a3_walls += H(3.2, 5.4, 8.2, t=0.12, openings=[(6.9, 7.7, "door")])                                        # 主臥/主衛
a3_walls += V(6.4, 3.2, 7.0, t=0.12, openings=[(5.7, 6.5, "door")])                                        # 衛浴西牆（客衛門）
a3_walls += H(4.9, 6.4, 8.2, t=0.12)                                                                        # 主衛/客衛

a3_furn = [
    F("washer", 0.55, 0.75, 0.65, 0.65, 0.9, "#F2F2F0", 0, "洗衣機"),
    F("sink", 1.42, 0.45, 0.9, 0.55, 0.85, CREAM, 0, "工作陽台洗手台"),
    F("plant", 2.22, 0.55, 0.5, 0.5, 1.2, SAGE, 0, "陽台植栽"),
    F("bed", 0.75, 3.05, 1.2, 2.05, 0.6, "#C9D1D3", 0, "次臥床"),
    F("wardrobe", 2.26, 2.6, 1.6, 0.55, 2.86, "#ECE8E1", -R90, "次臥衣櫃"),
    F("desk", 1.7, 4.65, 1.3, 0.6, 0.75, WOOD, 0, "書桌"),
    F("chair", 1.7, 5.25, 0.48, 0.48, 0.85, TERRA, math.pi, "書椅"),
    F("shelf", 0.25, 5.2, 1.5, 0.4, 1.9, WOOD, R90, "書櫃"),
    F("sofa", 1.35, 6.4, 1.6, 0.85, 0.8, "#7E8C78", 0, "彈性空間沙發床"),
    F("table", 3.75, 1.7, 1.5, 0.9, 0.75, WOOD, R90, "餐桌"),
    F("chair", 3.02, 1.15, 0.46, 0.46, 0.85, CREAM, R90), F("chair", 3.02, 2.25, 0.46, 0.46, 0.85, CREAM, R90),
    F("chair", 4.48, 1.15, 0.46, 0.46, 0.85, CREAM, -R90), F("chair", 4.48, 2.25, 0.46, 0.46, 0.85, CREAM, -R90),
    F("plant", 3.75, 1.7, 0.3, 0.3, 0.38, SAGE, 0, "餐桌花藝", baseY=0.75),
    F("counter", 5.02, 1.5, 1.6, 0.62, 0.92, "#ECE8E1", -R90, "廚房流理台"),
    F("stove", 5.05, 1.05, 0.6, 0.58, 0.93, GREY, -R90, "爐台"),
    F("sink", 5.05, 1.85, 0.7, 0.55, 0.93, "#ECE8E1", -R90, "廚房水槽"),
    F("fridge", 5.0, 0.44, 0.7, 0.68, 1.85, "#ECE8E1", -R90, "冰箱"),
    F("rug", 4.05, 5.15, 2.6, 2.2, 0.03, "#E2DBCF", 0, "客廳地毯"),
    F("sofa", 4.75, 5.15, 2.3, 0.95, 0.82, "#B8AFA2", -R90, "客廳沙發"),
    F("table", 3.85, 5.15, 1.1, 0.6, 0.42, "#6B4F3A", R90, "茶几"),
    F("tv", 2.9, 5.15, 1.5, 0.4, 1.3, "#1E1F21", R90, "電視牆"),
    F("plant", 5.6, 6.6, 0.5, 0.5, 1.3, SAGE, 0, "客廳植栽"),
    F("bed", 6.95, 1.35, 1.8, 2.15, 0.62, "#F4F1EC", 0, "主臥雙人床"),
    F("wardrobe", 5.76, 1.1, 2.0, 0.55, 2.86, "#ECE8E1", R90, "主臥衣櫃"),
    F("desk", 7.8, 2.8, 0.65, 0.45, 0.75, "#6B4F3A", 0, "梳妝桌"),
    F("shower", 7.55, 4.3, 1.1, 1.1, 2.1, "#E8F0F2", 0, "主衛淋浴"),
    F("toilet", 6.8, 3.64, 0.45, 0.7, 0.75, "#F7F7F5", 0, "主衛馬桶"),
    F("sink", 6.88, 4.55, 0.8, 0.5, 0.85, "#6B4F3A", math.pi, "主衛洗手台"),
    F("toilet", 7.75, 5.5, 0.45, 0.7, 0.75, "#F7F7F5", -R90, "客衛馬桶"),
    F("sink", 7.7, 6.55, 0.8, 0.5, 0.85, "#6B4F3A", math.pi, "客衛洗手台"),
    F("shower", 6.95, 5.44, 0.95, 0.9, 2.1, "#E8F0F2", 0, "客衛淋浴"),
    F("door", 3.0, 6.92, 0.92, 0.06, 2.15, "#3F3B36", 0, "玄關大門"),
]

A3 = dict(
    name="A3戶", ping=26.21, mainPing=16.20, balconyPing=1.10, publicPing=8.91,
    roomsText="2+1房2廳2衛", priceWan=1944.8, downWan=486.2, installmentWan=29.2,
    width=8.2, depth=7.0, ceiling=2.9,
    spawn=dict(x=3.48, z=6.35, yaw=0),
    floors=[
        FL(0, 0, 2.6, 1.7, "balcony", "工作陽台"), FL(0, 1.7, 2.6, 2.6, "wood", "次臥"),
        FL(0, 4.3, 2.6, 2.7, "wood", "彈性書房"), FL(2.6, 0, 2.8, 3.4, "wood", "餐廳・廚房"),
        FL(2.6, 3.4, 3.8, 3.6, "wood", "客廳"), FL(5.4, 0, 2.8, 3.2, "wood", "主臥"),
        FL(5.4, 3.2, 1.0, 3.8, "wood", ""), FL(6.4, 3.2, 1.8, 1.7, "bath", "主衛"),
        FL(6.4, 4.9, 1.8, 2.1, "bath", "客衛"),
    ],
    walls=a3_walls, furniture=a3_furn,
    tour=[
        dict(label="玄關", x=3.48, z=6.35, yaw=0, note="進門直通客餐廳，格局方正、幾乎無走道浪費"),
        dict(label="客廳", x=5.3, z=6.35, yaw=1.15, note="沙發面西電視牆，南面落地窗採光"),
        dict(label="餐廳廚房", x=3.75, z=3.65, yaw=0, note="餐桌靠北窗，廚房流理台沿東牆一字排開"),
        dict(label="主臥", x=6.0, z=2.9, yaw=0.4, note="東北角主臥，北、東雙面開窗，含套衛"),
        dict(label="次臥", x=2.2, z=4.0, yaw=1.2, note="西側次臥連工作陽台，洗衣曬衣動線短"),
        dict(label="彈性書房", x=2.3, z=6.4, yaw=1.1, note="+1 彈性空間：書房、客房或小孩房都行"),
        dict(label="工作陽台", x=1.6, z=2.1, yaw=0, note="西北工作陽台，洗衣機與植栽都放得下"),
    ],
)

# ---------------- A1 ----------------
a1_walls = []
a1_walls += H(0, 0, 8.8, openings=[(0.6, 3.0, "window"), (4.0, 5.4, "window"), (6.2, 8.4, "window")])        # 北牆
a1_walls += H(8.2, 0, 10.6, openings=[(0.4, 2.2, "glass"), (3.0, 5.2, "window"), (6.0, 7.2, "window")])     # 南牆
a1_walls += V(0, 0, 8.2, openings=[(0.6, 2.4, "window"), (4.0, 5.2, "window"), (6.9, 8.0, "glass")])       # 西牆
a1_walls += V(8.8, 0, 8.2, openings=[(0.6, 2.8, "window"), (4.2, 5.6, "window"), (5.75, 6.45, "door")])                            # 東牆(主體)
a1_walls += V(10.6, 6.2, 8.2, openings=[(6.95, 7.9, "door")])                                                # 玄關大門(東)
a1_walls += H(6.2, 9.7, 10.6, openings=[(0.2, 1.0, "window")])  # 玄關北牆（西段開放連走道）
a1_walls += V(3.6, 0, 3.4, t=0.12, openings=[(2.5, 3.4, "door")])                                            # 主臥東牆
a1_walls += H(3.4, 0, 3.6, t=0.12, openings=[(0.7, 1.5, "door")])                                            # 主臥/主衛
a1_walls += V(5.8, 0, 3.0, t=0.12, openings=[(2.1, 3.0, "door")])                                            # 次臥東牆
a1_walls += H(3.0, 3.6, 5.8, t=0.12)                                                                         # 次臥南牆
a1_walls += V(2.0, 3.4, 5.8, t=0.12, openings=[(4.9, 5.8, "door")])                                          # 主衛東牆
a1_walls += H(5.8, 0, 3.8, t=0.12, openings=[(2.6, 3.5, "door")])                                            # 主衛/更衣南牆
a1_walls += V(3.8, 3.4, 6.6, t=0.12, openings=[(3.6, 4.5, "door"), (5.9, 6.6, "door")])                      # 西側隔間
a1_walls += H(6.6, 0, 5.6, t=0.12, openings=[(1.0, 1.9, "door"), (4.2, 5.3, "door")])                        # 廚房/陽台北牆
a1_walls += V(2.6, 6.6, 8.2, t=0.12, openings=[(6.9, 7.9, "door")])                                          # 陽台/廚房
a1_walls += V(5.6, 5.8, 8.2, t=0.12, openings=[(5.75, 6.45, "door")])                                          # 第三房西牆
a1_walls += H(5.7, 5.6, 8.8, t=0.12, openings=[(6.8, 7.7, "door")])
a1_walls += H(6.5, 5.6, 8.8, t=0.12, openings=[(6.2, 7.0, "door"), (7.9, 8.6, "door")])                                          # 第三房/客衛北牆
a1_walls += V(7.6, 6.5, 8.2, t=0.12)                                          # 客衛西牆

a1_furn = [
    F("bed", 1.75, 1.55, 1.9, 2.2, 0.62, "#F4F1EC", 0, "主臥雙人床"),
    F("wardrobe", 3.25, 1.2, 2.2, 0.55, 2.86, "#ECE8E1", -R90, "主臥衣櫃"),
    F("desk", 0.65, 3.0, 1.15, 0.55, 0.75, "#6B4F3A", 0, "梳妝桌"),
    F("chair", 0.65, 2.5, 0.44, 0.44, 0.82, TERRA, 0),
    F("bath", 0.75, 4.6, 1.15, 2.0, 0.58, "#F7F7F5", 0, "主衛浴缸"),
    F("toilet", 1.62, 3.85, 0.45, 0.7, 0.75, "#F7F7F5", 0, "主衛馬桶"),
    F("sink", 1.55, 5.35, 0.85, 0.5, 0.85, "#6B4F3A", math.pi, "主衛洗手台"),
    F("wardrobe", 2.9, 4.15, 1.6, 0.55, 2.86, "#ECE8E1", 0, "更衣衣櫃"),
    F("shelf", 2.35, 5.35, 1.4, 0.4, 1.9, WOOD, R90, "收納櫃"),
    F("bed", 4.7, 1.35, 1.5, 2.05, 0.6, "#C9D1D3", 0, "次臥床"),
    F("wardrobe", 5.45, 0.95, 1.7, 0.55, 2.86, "#ECE8E1", -R90, "次臥衣櫃"),
        F("rug", 7.3, 1.9, 2.7, 2.4, 0.03, "#E2DBCF", 0, "客廳地毯"),
    F("sofa", 6.45, 1.45, 2.3, 0.98, 0.82, "#B8AFA2", R90, "客廳沙發"),
    F("table", 7.35, 1.9, 1.15, 0.62, 0.42, "#6B4F3A", R90, "茶几"),
    F("tv", 8.45, 1.9, 1.7, 0.4, 1.4, "#1E1F21", -R90, "電視牆"),
    F("plant", 8.35, 3.25, 0.5, 0.5, 1.35, SAGE, 0, "客廳植栽"),
    F("table", 5.05, 4.55, 1.7, 0.95, 0.75, WOOD, 0, "六人餐桌"),
    F("chair", 4.5, 3.9, 0.46, 0.46, 0.85, CREAM, 0), F("chair", 5.6, 3.9, 0.46, 0.46, 0.85, CREAM, 0),
    F("chair", 4.5, 5.2, 0.46, 0.46, 0.85, CREAM, math.pi), F("chair", 5.6, 5.2, 0.46, 0.46, 0.85, CREAM, math.pi),
    F("chair", 4.05, 4.55, 0.46, 0.46, 0.85, CREAM, R90), F("chair", 6.05, 4.55, 0.46, 0.46, 0.85, CREAM, -R90),
    F("counter", 4.15, 7.85, 1.9, 0.65, 0.92, "#9AA197", math.pi, "廚房流理台"),
    F("stove", 3.55, 7.85, 0.62, 0.6, 0.93, GREY, math.pi, "爐台"),
    F("sink", 4.6, 7.85, 0.8, 0.55, 0.93, "#ECE8E1", math.pi, "廚房水槽"),
    F("fridge", 5.28, 7.8, 0.6, 0.68, 1.85, "#ECE8E1", math.pi, "冰箱"),
    F("washer", 0.6, 7.55, 0.65, 0.65, 0.9, "#F2F2F0", math.pi, "洗衣機"),
    F("sink", 1.5, 7.9, 0.9, 0.52, 0.85, "#ECE8E1", math.pi, "陽台洗手台"),
    F("plant", 0.35, 6.9, 0.4, 0.4, 1.25, SAGE, 0, "陽台植栽"),
    F("bed", 6.2, 7.4, 1.1, 1.6, 0.6, "#D8CFC0", 0, "第三房床"),
    F("wardrobe", 7.32, 7.6, 0.75, 0.5, 2.86, "#ECE8E1", -R90, "第三房衣櫃"),
    F("shower", 8.25, 6.95, 0.95, 0.95, 2.1, "#E8F0F2", 0, "客衛淋浴"),
    F("toilet", 7.95, 7.8, 0.45, 0.7, 0.75, "#F7F7F5", 0, "客衛馬桶"),
    F("sink", 8.45, 7.85, 0.65, 0.48, 0.85, "#6B4F3A", math.pi, "客衛洗手台"),
    F("shelf", 10.35, 7.4, 1.4, 0.32, 1.15, WOOD, -R90, "玄關鞋櫃"),
    F("plant", 10.25, 7.95, 0.45, 0.45, 1.15, SAGE, 0, "玄關植栽"),
    F("door", 10.52, 6.95, 0.92, 0.06, 2.15, "#3F3B36", -R90, "玄關大門"),
]

A1 = dict(
    name="A1戶", ping=35.32, mainPing=21.91, balconyPing=1.43, publicPing=11.98,
    roomsText="3房2廳2衛", priceWan=2620.7, downWan=655.2, installmentWan=39.3,
    width=10.6, depth=8.2, ceiling=2.9,
    spawn=dict(x=10.0, z=7.42, yaw=R90),
    floors=[
        FL(0, 0, 3.6, 3.4, "wood", "主臥"), FL(3.6, 0, 2.2, 3.0, "wood", "次臥"),
        FL(5.8, 0, 3.0, 3.6, "wood", "客廳"), FL(0, 3.4, 2.0, 2.4, "bath", "主衛"),
        FL(2.0, 3.4, 1.8, 2.4, "wood", "更衣間"), FL(3.8, 3.0, 5.0, 2.8, "wood", "餐廳"),
        FL(0, 5.8, 3.8, 0.8, "wood", ""), FL(0, 6.6, 2.6, 1.6, "balcony", "工作陽台"),
        FL(2.6, 6.6, 3.0, 1.6, "tile", "廚房"), FL(3.8, 5.8, 1.8, 0.8, "wood", ""),
        FL(5.6, 5.7, 3.2, 0.8, "wood", ""), FL(5.6, 6.5, 2.0, 1.7, "wood", "第三房"), FL(7.6, 6.5, 1.2, 1.7, "bath", "客衛"),
        FL(8.8, 6.2, 1.8, 2.0, "tile", "玄關"),
    ],
    walls=a1_walls, furniture=a1_furn,
    tour=[
        dict(label="玄關", x=10.0, z=7.42, yaw=R90, note="東南進門，長玄關把落塵區和生活區分開"),
        dict(label="客廳", x=6.1, z=3.35, yaw=-1.15, note="東北角客廳，北、東雙面採光"),
        dict(label="餐廳", x=5.05, z=5.7, yaw=0, note="六人餐桌，連通客廳與廚房"),
        dict(label="廚房", x=4.1, z=6.35, yaw=math.pi, note="南面廚房加中島，旁邊就是工作陽台"),
        dict(label="主臥", x=3.1, z=3.0, yaw=-0.7, note="西北主臥含更衣間與浴缸套衛"),
        dict(label="次臥", x=5.35, z=2.6, yaw=1.2, note="北面次臥，書桌靠窗"),
        dict(label="第三房", x=6.6, z=6.55, yaw=math.pi, note="南面第三房，小孩房或書房皆可"),
        dict(label="工作陽台", x=1.45, z=6.35, yaw=math.pi, note="西南工作陽台，洗衣曬衣不進室內"),
    ],
)

out = dict(units=dict(A3=A3, A1=A1))
path = pathlib.Path(__file__).with_name("layout.json")
path.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
for k, u in out["units"].items():
    print(k, "walls", len(u["walls"]), "furniture", len(u["furniture"]), "tour", len(u["tour"]))
print("wrote", path)
