# 縵庭吾境 3D 參觀 — 渲染效能盤點與 iPhone Safari 預算建議

> **盤點角色**：Antigravity（渲染效能盤點）  
> **分析對象**：`js/app.js`、`js/furniture.js`、`js/textures.js`、`data/layout.json`、`index.html`  
> **量化腳本**：`data/perf_check.py`（已實跑驗證，零外部相依）  
> **結論摘要**：目前**三角面數非常輕（約 4.4–4.7 萬面）**，不是瓶頸；但**每幀 Draw Calls 高達 ~900–1,416（嚴重超標 3–5 倍）**、**第一人稱即時光源高達 10–13 盞（超標 2–3 倍）**，且 `2048×2048` `PCFSoftShadowMap` 每幀 60Hz 全量重繪。在桌面電腦可順跑，但在 **iPhone Safari（高 DPR + WebGL2 + TBDR GPU）上容易掉幀、發熱與切換卡頓**。**不建議再疊加 SSAO / Bloom 後處理**；應先收斂 Draw Calls、光源數與陰影重繪策略，即可同時達成更真實的光影與 60fps 流暢度。

---

## 一、現行渲染管線與光影設定盤點

以下由 `python3 data/perf_check.py` 直接解析 `js/app.js` 與 `js/textures.js` 取得：

| 項目 | 目前設定 | 程式碼位置 | 手機端效能評析 |
| :--- | :--- | :--- | :--- |
| **WebGLRenderer** | `{ antialias: true }` | `js/app.js:32` | MSAA 在 iPhone Retina 螢幕開銷中等，搭配高 DPR 時 fill-rate 成本顯著上升 |
| **pixelRatio** | `Math.min(devicePixelRatio, 2)` | `js/app.js:33` | iPhone（DPR=3）會以 **2×** 渲染（約 `786×1704` ≈ 134 萬像素），為 DPR=1 的 **4 倍像素量** |
| **色調映射 / 色彩** | `ACESFilmicToneMapping` (`exposure=1.05`)、`SRGBColorSpace` | `js/app.js:37-39` | 成本極低，建議保留 |
| **環境光反射 (IBL)** | `PMREMGenerator` + `RoomEnvironment` (`intensity=0.32`) | `js/app.js:46-48` | 高性價比真實感來源，建議保留；但 `pmrem` 與 `RoomEnvironment` 產圖後未 `.dispose()` |
| **天空穹頂** | `SphereGeometry(180, 24, 16)` + 自訂 `ShaderMaterial` | `js/app.js:50-66` | 僅 1 DC / 720 tris，成本極低，建議保留 |
| **陰影貼圖** | `enabled=true`、`PCFSoftShadowMap`、`2048×2048`、`autoUpdate=true` | `js/app.js:35-36, 72-79` | **主要瓶頸之一**：30m×30m（約 1.46 cm/texel）每幀 60Hz 重繪全戶 540–605 個投影 Mesh；且 `sun.shadow.radius=3` 對 `PCFSoftShadowMap` 無效 |
| **即時光源數** | 全域 3 盞（`HemisphereLight`×1 + `DirectionalLight`×2）+ **每室 1 盞 `PointLight`** | `js/app.js:68-83, 320-322` | **主要瓶頸之一**：第一人稱時 A3 共 **10 盞**、A1 共 **13 盞**，每個 PBR 像素皆逐盞計算 |
| **玻璃材質** | `MeshPhysicalMaterial` + `transparent` + `DoubleSide` | `js/app.js:269` | Shader 較 `MeshStandardMaterial` 重，且雙面繪製造成 2× 透明 overdraw |
| **家具接觸陰影** | 每件落地家具 1 張透明 `PlaneGeometry`（blob） | `js/app.js:326-342` | 視覺效果好（極佳的假 AO），但目前每件獨立 draw call（A3 +31、A1 +36） |
| **批次合批 / 實例化** | `InstancedMesh = 無`、`mergeGeometries = 無` | `js/app.js`, `js/furniture.js` | **最大瓶頸**：每個小零件（每本書、每片花瓣、每條馬路虛線）都各自建立 Geometry 並送出 1 次 Draw Call |
| **後處理管線** | 無（無 `EffectComposer` / SSAO / Bloom） | `js/app.js` | 正確選擇，手機端應維持關閉 |
| **程序化貼圖啟動** | `makeTextures()` 同步生成 9 張（6×512² + 3×256²，共 **1,769,472 px**，基礎 VRAM ~9 MB） | `js/textures.js`, `js/app.js:120` | 主執行緒同步計算易造成手機首幀卡頓；其中 `wood`、`woodDark`、`rug` 三張 512² 已生成但 `app.js` **並未使用** |
| **切戶記憶體回收** | `scene.remove(unitGroup)` 前**無任何 `.dispose()`** | `js/app.js:240` | 反覆切換 A3↔A1 會累積殘留幾何、地板 clone 貼圖、blob 貼圖與房間標籤 `CanvasTexture`，iOS Safari 有閃退風險 |

---

## 二、每戶家具件數與 Mesh / Draw Call 量化盤點

執行 `python3 data/perf_check.py` 實測結果如下：

### 2.1 戶型總覽比較（A3 vs A1）

| 指標 | A3 戶（26.21 坪，8.2×7.0m） | A1 戶（35.32 坪，10.6×8.2m） | 備註 |
| :--- | :---: | :---: | :--- |
| **家具件數** | **34 件** | **38 件** | 皆覆蓋於 `furniture.js` 20 種 type |
| **家具 Mesh 數**（投影數） | **451**（441） | **495**（487） | 平均每件家具 13.0–13.3 個獨立 Mesh |
| **家具接觸陰影（Blob）** | **31**（透明平面） | **36**（透明平面） | `rug`、`door`、`baseY>0` 除外 |
| **建築結構 Mesh 數** | 地板 9 + 牆窗踢腳 140 + 梁 4 + 天花板燈具 8（俯瞰為標籤 8）= **161** | 地板 14 + 牆窗踢腳 166 + 梁 4 + 天花板燈具 11（俯瞰為標籤 11）= **195** | 牆段含踢腳板、窗框分隔柱與玻璃片 |
| **周邊環境 + 天空穹頂** | **97**（投影 54，含 34 條道路虛線、24 棵樹、6 鄰棟） | **97**（同左） | 基地共用 |
| **單戶可視總 Mesh** | **643** | **726** | 第一人稱與俯瞰巧合同數 |
| **全場景總 Mesh（含環境）** | **740**（透明 56–64） | **823**（透明 59–70） | 每多 1 位同戶連線訪客再 **+5** meshes |
| **全場景三角面數** | **46,586 tris**（俯瞰 46,030） | **43,912 tris**（俯瞰 43,122） | 遠低於手機 150k 上限，幾何面數非常安全 |
| **第一人稱即時光源數** | **10 盞**（3 全域 + 7 室 PointLight） | **13 盞**（3 全域 + 10 室 PointLight） | 俯瞰模式隱藏天花板後降為 3 盞 |
| **Shadow Pass Draw Calls** | **~561 / 幀**（戶內 543 + 近處環境 ~18） | **~623 / 幀**（戶內 605 + 近處環境 ~18） | 30×30m 陰影視錐每幀重繪 100% 戶內投影物 |
| **估計每幀總 Draw Calls（第一人稱）** | **~907 – 1,018**（主 346–457 + 陰影 ~561） | **~1,010 – 1,134**（主 387–511 + 陰影 ~623） | Three.js 無遮蔽剔除，隔牆房間仍會繪製 |
| **估計每幀總 Draw Calls（俯瞰模式）** | **~1,273**（主 ~713 + 陰影 ~560） | **~1,416**（主 ~794 + 陰影 ~622） | 幾乎全場景進入攝影機視錐，壓力最高 |

> **註**：Draw Call 估算以「每個未合批 `Mesh` / `Sprite` = 1 Draw Call」計；主攝影機 Pass 第一人稱取視錐內 50%–65% 戶內物件 + 25%–40% 周邊環境；Shadow Pass 因正交視錐 30×30m 涵蓋整戶，100% 戶內投影 Mesh 每幀皆需重繪。

---

### 2.2 `furniture.js` 各 Type 部件數明細（Draw Call 熱點來源）

| Type | 單件 Mesh 規則（依 `js/furniture.js`） | A3 件數 / 總 Mesh | A1 件數 / 總 Mesh | A3 / A1 三角面數 | 效能觀察 |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **`chair`** | 13（4 腳 + 座面 2 + 立柱 2 + 5 條曲面椅背） | 5 / **65** | 7 / **91** | 780 / 1,092 | **A3/A1 總 Mesh 第一名**，高度重複最適合實例化/合批 |
| **`shelf`** | **34**（底櫃 6 + 背板 1 + 側板 2 + 層板 4 + **21 本書**） | 1 / **34** | 2 / **68** | 408 / 816 | **單件最重（34 DC）**，21 本書與層板全投陰影 |
| **`plant`** | 小盆（`h≤0.65`）**28**；大盆 **18**（多顆 16×12 球體 + 24 段圓柱） | 3 / **64** | 3 / **54** | **16,896 / 12,864** | **三角面數佔全戶家具 49%–57%**！單一餐桌小花藝即 28 DC / 8,320 tris |
| **`sink`** | 13（含「衛」字加鏡子 = 15） | 4 / **56** | 4 / **56** | 1,680 / 1,680 | 櫃門、龍頭、面盆細件多且全投影 |
| **`bed`** | 單人 13 / 雙人 14 | 2 / **27** | 3 / **42** | 1,344 / 2,544 | 合理，可單件內依材質 merge |
| **`wardrobe`** | 2 門 6 / 4 門（`w/d>2.5`）10 | 2 / **20** | 4 / **36** | 240 / 432 | 單純方塊組合，極適合合批 |
| **`sofa`** | 2 人 16 / 3 人（`w/d>2.3`）19 | 2 / **35** | 1 / **19** | 1,780 / 908 | 坐墊滾邊、靠枕各自獨立 Mesh |
| **`desk`** | 梳妝桌 12 / 書桌（含螢幕與鍵盤 3 排）17 | 2 / **29** | 1 / **12** | 348 / 144 | 鍵盤 3 排細條不應開啟 `castShadow` |
| **`shower`** | 13（含 2 透明玻璃、3 排水條） | 2 / **26** | 1 / **13** | 816 / 408 | 3 條微米級排水孔格柵各自投影 |
| **`table`** | 9（4 腳 + 4 圍板 + 桌面） | 2 / **18** | 2 / **18** | 216 / 216 | 輕量 |
| **`stove`** | 17（含 8 爐環 + 4 旋鈕皆 24 段圓柱） | 1 / **17** | 1 / **17** | 1,212 / 1,212 | 旋鈕/爐環無須投影 |
| **`toilet`** | 7（含 `TorusGeometry(10,32)` 640 tris） | 2 / **14** | 2 / **14** | 3,120 / 3,120 | 單件面數偏高但件數少，影響可控 |
| **`door`** | 12 | 1 / **12** | 1 / **12** | 144 / 144 | 輕量 |
| **`counter`** | 2 門 7 / 4 門 11 | 1 / **11** | 1 / **11** | 132 / 132 | 輕量 |
| **`bath`** | 9（水面不投影） | 0 / 0 | 1 / **9** | 0 / 108 | 輕量 |
| **`washer`** | 7（含 4 圓柱旋鈕/門框） | 1 / **7** | 1 / **7** | 420 / 420 | 輕量 |
| **`tv`** | 7（螢幕不投影） | 1 / **7** | 1 / **7** | 84 / 84 | 輕量 |
| **`fridge`** | 5 | 1 / **5** | 1 / **5** | 60 / 60 | 輕量 |
| **`rug`** | 4（皆不投影） | 1 / **4** | 1 / **4** | 48 / 48 | 輕量 |

**單件最重家具 Top 5（兩戶綜合）**：
1. **書櫃 / 收納櫃 / 玄關鞋櫃 (`shelf`)**：`34 meshes`（全投影）
2. **餐桌花藝 (`plant`, h=0.38m)**：`28 meshes`（全投影）、`8,320 tris`
3. **客廳 3 人沙發 (`sofa`)**：`19 meshes`（全投影）、`908 tris`
4. **落地植栽 (`plant`, h>0.65m)**：`18 meshes`（全投影）、`4,288 tris`
5. **爐台 (`stove`) / 書桌 (`desk`)**：各 `17 meshes`

---

## 三、iPhone Safari 流暢效能預算建議（目標 60fps / 穩定 ≥45fps）

針對 iPhone（iPhone 12–16 系列，Safari WebGL2 + Apple TBDR GPU + 嚴格記憶體上限與降頻溫控），建議將預算訂在以下紅線內：

| 效能維度 | iPhone Safari 建議預算 | 目前實況（A1 較重戶） | 判定 |
| :--- | :--- | :--- | :---: |
| **每幀總 Draw Calls（含 Shadow Pass）** | **建議 ≤ 180（警戒 250，硬上限 300）** | 第一人稱 **~1,010–1,134**；俯瞰 **~1,416** | **嚴重超標（4–5×）** |
| **主攝影機 Pass Draw Calls** | **≤ 120–150** | 第一人稱 ~387–511；俯瞰 ~794 | **嚴重超標** |
| **即時光源數（同時作用於 PBR Shader）** | **≤ 3–4 盞**（1 Hemi + 1 Dir 太陽 + 最多 1–2 盞動態 PointLight） | 第一人稱 **10 盞（A3）/ 13 盞（A1）** | **嚴重超標（3×）** |
| **陰影貼圖解析度與更新頻率** | **手機 `1024×1024`（桌面可維持 `2048×2048`）**；`PCFShadowMap`；**靜態陰影按需更新（`autoUpdate = false`）** | 固定 `2048×2048` + `PCFSoftShadowMap` + **每幀 60Hz 重繪** | **超標（4× 像素 + 60Hz 空轉）** |
| **pixelRatio（渲染解析度倍率）** | **手機上限 `1.5`**（省電/低規 `1.25`）；桌面維持 `Math.min(dpr, 2)` | 全裝置 `Math.min(dpr, 2)`（iPhone 渲染 4× 像素） | **偏高** |
| **總三角面數** | **≤ 150,000 tris** | 43,912 – 46,586 tris | **安全** |
| **透明物體（Alpha Blending）數** | **≤ 20–25 個**（減少 TBDR overdraw） | 56 – 70 個（含 31–36 blob、12 窗玻璃、6 鄰棟、標籤） | **偏高** |
| **後處理（SSAO / Bloom）** | **手機端一律關閉** | 目前無 | **安全（維持關閉）** |

### 3.1 關於後處理（SSAO / GTAO / Bloom）的評估：是否適合？

**明確結論：iPhone Safari 不適合啟用即時 SSAO / GTAO 或多 Pass Bloom 後處理。**

原因如下：
1. **破壞 TBDR 原生 MSAA 與記憶體頻寬倍增**：`EffectComposer` 會將場景改繪至離屏 `WebGLRenderTarget`（浮點/半浮點 FBO），iPhone Safari 的 Apple GPU 屬於 Tile-Based Deferred Rendering，多 Pass 後處理會強制頻繁 flush/resolve tile memory 至系統 RAM，耗電與發熱暴增，且 MSAA RenderTarget 在 iOS WebGL2 上額外吃重。
2. **SSAO / GTAO 需要額外 Depth + Normal Pass**：相當於把目前還沒合批的 700–800 個 Mesh 再重繪一次，加上每像素 8–16 次螢幕空間採樣，iPhone 上幀率會直接腰斬（跌至 15–25fps）。
3. **Bloom 多層高斯模糊對高 DPR 螢幕不友善**：會大幅抬高 fill-rate，且目前室內參觀以寫實採光為主，僅吸頂燈罩需要微光暈，開全螢幕 Bloom 性價比極低。

**替代方案（低成本換取 80% 以上的真實感）**：
- **取代 SSAO**：專案已經實作了極聰明的**家具底部接觸陰影（blob）**！只要把它們合併為 1 個 `InstancedMesh`（31–36 DC → **1 DC**），並替牆腳／天花板交界加上極簡漸層 AO 貼圖或頂點色微暗化（Vertex Color AO），完全零後處理就能獲得接近 SSAO 的立體接觸感。
- **取代 Bloom**：在每個吸頂燈下放 1 張共用 `AdditiveBlending` 柔光圓暈 Sprite（或合併為 1 個 `InstancedMesh`），視覺上就有溫暖燈暈，成本幾乎為 0。

---

## 四、其他已發現的隱藏效能地雷（程式碼審計附記）

除了 Draw Call 與光源數外，審計 `js/app.js`、`js/textures.js`、`index.html` 還發現以下 5 個實質影響 iPhone Safari 體驗的問題：

1. **切換俯瞰模式觸發 PBR Shader 全量重編卡頓**（`js/app.js:320-322, 640`）  
   所有房間 `PointLight` 都掛在 `ceilingGroup` 下；當 `wallScale` 跨過 `0.85` 切換 `ceilingGroup.visible` 時，場景有效 `PointLight` 數會在 `0 ↔ 7`（A3）或 `0 ↔ 10`（A1）間突變，迫使 Three.js 當幀重編所有材質 Shader，在 iOS 上會造成明顯卡頓（100–400ms）。建議改為**固定 2–3 盞常駐 PointLight 池**，不需要時將 `.intensity = 0`（不隱藏物件），即可永久消除重編卡頓。
2. **`mat()` 材質快取 Key 在傳入數值色碼時會發生數值相加碰撞**（`js/app.js:124`）  
   `const k = color + rough + metal;` 當 `color` 為 hex 數值（如 `0x5d8a4a`）而非字串時，JS 會做加法 `6130250 + 1 + 0 = 6130251`（而不是字串拼接），應改為 `` `${color}_${rough}_${metal}` ``。
3. **切換戶型（A3 ↔ A1）未釋放 GPU 資源導致 VRAM 洩漏**（`js/app.js:240, 248, 253, 326`）  
   每次 `buildUnit()` 都會重新建立數百個 `BufferGeometry`、9–14 張 `clone()` 地板貼圖與材質、1 張 `blobTex` 及 8–11 張房間標籤 `CanvasTexture`，切換戶型時僅 `scene.remove(unitGroup)` 未呼叫 `.dispose()`。
4. **`js/textures.js` 啟動同步生成 3 張未使用的 512×512 貼圖**（`js/textures.js:64, 96`）  
   `TEX.wood`、`TEX.woodDark`、`TEX.rug` 在載入時同步計算了 **786,432 像素**（約佔總啟動 CPU 時間 44% 與 ~4 MB VRAM），但 `js/app.js` 實際上從未引用這 3 張貼圖（木地板仍用 `app.js:219` 自己的 `woodTex`）。
5. **CSS `backdrop-filter: blur(8px)` 疊在全螢幕 WebGL 上**（`index.html:13`）  
   iPhone Safari 上多個毛玻璃 `.panel` 浮在即時渲染的 `<canvas>` 上，會強制 WebKit 每幀對 WebGL 畫面做合成回讀模糊；若手機實測仍吃緊，可在 `@media (pointer: coarse)` 改為不透明高質感半透背景（`rgba(255,250,242,0.96)`，拿掉 `backdrop-filter`）。

---

## 五、優先順序優化路線圖（給光影與程式實作參考）

| 優先序 | 優化項目 | 預估效能收益（以 A1 為例） | 實作難度 |
| :---: | :--- | :--- | :---: |
| **P0（立刻做）** | **靜態陰影按需更新 + 手機降解析度**：`shadowMap.autoUpdate = false`，僅在 `buildUnit`、`applyTime`、俯瞰動畫與訪客移動時觸發 `needsUpdate = true`（或訪客陰影 10Hz 節流）；觸控裝置 `shadow.mapSize = 1024`、`PCFShadowMap`、`pixelRatio ≤ 1.5` | 每幀直接省掉 **~623 Shadow Pass DC**（平時走動總 DC 立刻砍半以上）＋ 像素填充量降 **44%** | 低 |
| **P0（立刻做）** | **室內 PointLight 減為固定池 2–3 盞**：依玩家所在房間動態移動並平滑調強度（非當前房 `intensity = 0`），搭配現有 `RoomEnvironment` IBL 與燈具自發光補光 | PBR 片段著色器光源迴圈降 **70%–80%**，並徹底消除切換俯瞰時的 Shader 重編卡頓 | 低 |
| **P1（高報酬）** | **靜態幾何依材質合批 (`mergeGeometries`) + 接觸陰影/道路虛線/樹木改 `InstancedMesh`**：將同材質的牆/窗框/踢腳板、單戶家具部件（特別是書櫃 21 本書、7 張椅子、小盆栽花瓣）合併，並將 36 張 blob 合併為 1 個 `InstancedMesh` | 主攝影機 Draw Calls 從 **~450–794 驟降至 ≤ 60–90**，俯瞰也能穩跑 60fps | 中 |
| **P1（高報酬）** | **關閉微小物體 `castShadow`**：書本、鍵盤、門把、排水孔、小花瓣、旋鈕、踢腳板、遠處行道樹改 `castShadow = false` | Shadow Pass DC 再降 **50%+**，且陰影畫面更乾淨無雜訊 | 低 |
| **P2（穩定性）** | **切戶 `.dispose()` + 移除未使用貼圖生成 + 玻璃改 `MeshStandardMaterial`（單面）** | 消除 iOS Safari 切戶記憶體洩漏、縮短首幀白屏約 **40%**、降低透明 overdraw | 低 |
