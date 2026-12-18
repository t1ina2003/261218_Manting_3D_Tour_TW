# 縵庭吾境 3D 多人參觀（A1・A3）

板橋「縵庭吾境」（甘霖建設，永翠路 × 香社一路）依傢俱配置參考圖建的 3D 虛擬參觀空間，
可以多人連線一起逛、聊天、切換 A3（26.21坪 2+1房）/ A1（35.32坪 3房）兩戶。

- **主力（Cloudflare）**：https://manting-3d-tour.t1ina2003.workers.dev/
- GitHub Pages（備援）：https://t1ina2003.github.io/261218_Manting_3D_Tour_TW/
- 邀請朋友：站內「邀請朋友」複製連結（帶房間碼），朋友打開就進同一個房間

## 建模方法（為什麼不用文生 3D）

GPT-6 Astra 在 Blender 裡出名的是「寫 bpy 程式建模」而不是吐一顆黑盒 mesh。
這裡用同一條路，三個 AI 分工：

```
格局圖照片 ──判讀──▶ data/layout.json（牆段/地板/家具，公尺座標，單一資料源）
                        ├─▶ blender/build_blender.py（Codex）─▶ .blend / .glb 可編輯模型
                        └─▶ js/app.js Three.js 程序化建模（Muse）─▶ 瀏覽器即時走動
多人連線：relay/worker.js（Antigravity）Cloudflare Worker + Durable Object WebSocket relay
```

- Claude 判讀格局圖與尺寸（A3 外框 8.2×7.0m、A1 L 型包絡），寫入核准未成立，
  `data/layout.json` 由 Muse 依其判讀接手以 `data/generate_layout.py` 產生。
- 改格局：改 `data/generate_layout.py` 後重跑產生 layout.json，網站與 Blender 同步更新。
- Blender 實跑（4.0.2 headless）：`blender -b --python blender/build_blender.py`
  產出 `blender/out/A3.glb`、`A1.glb`、`manting.blend`、`preview-A3.png`。

## 多人連線架構

GitHub Pages 是靜態站、不能跑伺服器，所以即時連線走 Cloudflare：
前端（Cloudflare Worker + KV 靜態檔，GitHub Pages 備援）→ `wss://manting-3d-relay.t1ina2003.workers.dev/room/<房間碼>`
→ Durable Object 房間廣播位置與聊天。協定與部署見 `relay/README.md`，
雙客戶端測試：`node relay/test.mjs wss://manting-3d-relay.t1ina2003.workers.dev`

## 操作

- 電腦：WASD / 方向鍵移動，拖曳轉頭，Shift 快走
- 手機：左下搖桿移動，拖曳畫面轉頭
- 下方看點按鈕可快速跳到玄關/客廳/主臥等位置；「俯瞰」切娃娃屋視角
- 點右上名單裡的朋友可以傳送到他旁邊（跨戶型也會自動切換）

## 注意

3D 尺寸依傢俱配置參考圖比例推估，價格為個人試算（6樓、74.2萬/坪），
非建商售價；實際格局、坪數與價格以建商圖說與契約為準。
