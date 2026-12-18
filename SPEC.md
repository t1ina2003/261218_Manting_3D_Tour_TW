# 縵庭吾境 3D 多人參觀 — 共同規格（Muse 主持，三 AI 分工）

建案：縵庭吾境（甘霖建設），新北市板橋區永翠路與香社一路交叉口，地上20層。
格局圖：assets/plan-a3.jpg（A3戶 26.21坪，主建物16.20、陽台1.10、公設8.91，2+1房2廳2衛）
assets/plan-a1.jpg（A1戶 35.32坪，主建物21.91、陽台1.43、公設11.98，3房2廳2衛）
assets/plan-floor.jpg（標準層平面，北邊香社一路、東邊永翠路）
樓高約 3.4m。價格表為使用者試算（6樓、74.2萬/坪）：A3 總價1944.8萬、自備25% 486.2萬、每期工程款1.5% 29.2萬；A1 總價2620.7萬、自備655.2萬、每期39.3萬。務必標示「試算，非建商售價」。

## 建模方法（定案方向，請各 AI 在自己範圍內驗證/補強）
不用文生3D黑盒 mesh。用「參數化程式建模」（GPT-6 Astra 在 Blender 裡寫 bpy 的同一條路）：
單一資料源 data/layout.json 描述牆段/地板/家具 → (1) Blender bpy 腳本產出 .blend/.glb 可編輯模型
(2) Three.js 在瀏覽器即時程序化建模（GitHub Pages 靜態站、手機可走）。
多人連線：GitHub Pages 不能跑伺服器 → Cloudflare Worker + Durable Object WebSocket relay（前端在 Pages）。

## layout.json schema（Claude 產出，Codex/前端共用）
座標：公尺，x 向東、z 向南（Three.js），原點在該戶西北角，y 向上。
{
 "units": {
  "A3": {
   "name":"A3戶", "ping":26.21, "mainPing":16.20, "balconyPing":1.10, "publicPing":8.91,
   "roomsText":"2+1房2廳2衛", "priceWan":1944.8, "downWan":486.2, "installmentWan":29.2,
   "width": 8.8, "depth": 7.2, "ceiling": 3.4,
   "spawn": {"x":4.4,"z":6.6,"yaw":3.14},
   "floors":[{"x":0,"z":0,"w":8.8,"d":7.2,"mat":"wood|tile|bath|balcony|rug","label":"客廳"}],
   "walls":[{"x1":0,"z1":0,"x2":8.8,"z2":0,"h":3.4,"t":0.15,"kind":"wall|window|glass|low"}],
   "furniture":[{"type":"bed|sofa|table|chair|desk|wardrobe|counter|fridge|tv|bath|toilet|sink|shower|washer|plant|rug|shelf|island|stove|door","x":1,"z":1,"rot":0,"w":1.6,"d":2.1,"h":0.6,"color":"#cbb79a","label":"主臥雙人床"}],
   "tour":[{"label":"玄關","x":4.4,"z":6.6,"yaw":3.14,"note":"一句話看點"}]
  },
  "A1": { ...同上... }
 }
}
- floors 的 x,z 是西北角；furniture 的 x,z 是中心，rot 為弧度（繞 y，0 = 長邊沿 x）。
- walls 用線段，門洞靠「斷開線段」留缺口（寬約0.9m），不要用布林。
- window 牆：前端/bpy 都畫成窗台0.9m + 玻璃 + 上楣；glass：落地玻璃+細框；low：h 約1.1 矮牆/欄杆。
- 尺寸要對得起坪數：A3 室內(主+陽台)約17.3坪=57.2㎡，外框約 8.8x7.0 上下；A1 約23.34坪=77.2㎡，外框約 10.5x8.0 上下（A1 有 L 型玄關，可用 floors 拼形狀，width/depth 為包絡）。
- 家具位置照傢俱配置參考圖擺（床、沙發、餐桌、廚房、衛浴、衣櫃、書桌、洗衣機、浴缸等），寧可多件有層次，不要空房。

## 分工
- Claude：看三張格局圖 → data/layout.json（A3+A1 兩戶完整）+ data/notes.md（判讀說明、哪些是推估）。
- Codex（Astra 式 bpy）：blender/build_blender.py 讀 ../data/layout.json 建模（牆/窗/地板/家具/材質/相機/燈光），
  匯出 blender/out/A3.glb、A1.glb 與 .blend（若本機無 Blender，腳本要能 `blender -b --python blender/build_blender.py` 一鍵跑；先 py_compile 驗證並在 blender/README.md 寫清楚）。
- Antigravity：relay/worker.js（Cloudflare Worker + Durable Object Room，WebSocket 多人 relay）+ relay/README.md（協定說明）+ relay/test.mjs（node 內建 WebSocket 雙客戶端測試，參數給 ws url）。
  協定：連 `wss://<host>/room/<roomCode>?name=<暱稱>&unit=A3`；伺服器給每個連線 id，
  訊息 JSON：{t:"hello",id,peers:[...]} {t:"join",peer} {t:"leave",id}
  {t:"pos",id,name,color,unit,x,z,yaw}（client 每 ~100ms 送自己的 pos，伺服器廣播給其他人並附 id）
  {t:"chat",id,name,text}。限制 text 長度、訊息大小；origin 只允許 https://t1ina2003.github.io 與 localhost（無 origin 的測試工具放行）。
- Muse：Three.js 前端、整合、部署 relay、推 GitHub Pages、實測多人。

## 驗收
- layout.json 可被 json 解析、兩戶都有 floors/walls/furniture/tour、家具 >= 25 件/戶。
- build_blender.py py_compile 通過；若裝得到 Blender 就實際跑出 glb。
- worker.js 語法正確（node --check 或等效），test.mjs 可跑。
不要改別人的檔案；不要 git commit（Muse 統一處理）；不要碰任何密鑰。
