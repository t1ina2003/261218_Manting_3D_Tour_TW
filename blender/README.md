# 縵庭吾境 Blender 建模

Blender 和 Three.js 共用 `data/layout.json`。程式按公尺尺寸建立可個別編輯的牆、窗和家具部件，改一個座標就能重新產生兩端一致的格局。文生 3D 生成的網格較難精確控制門洞寬度、家具位置和比例，也較難逐件修正。

## 執行

建議安裝 Blender 4.2 LTS，啟用內建 glTF 2.0 匯出功能，讓終端機能找到 `blender`。確認正式格局檔已寫完，在專案根目錄執行下列指令。無須另裝 Python 套件。

```sh
blender -b --python blender/build_blender.py
```

腳本先找腳本上層專案的 `data/layout.json`，再找目前工作目錄下的同一路徑。缺檔或 JSON 未完成時會報錯。測試用的 `blender/sample_layout.json` 僅含兩個示意房間，正式執行不會自動套用。

每次執行都會清空該 Blender 工作階段並重寫同名輸出。請先另存手動修改過的模型。終端機會列出各戶物件數，包含部件、太陽和相機。

- `blender/out/A3.glb`、`blender/out/A1.glb` 各含單戶模型、相機及太陽光。
- `blender/out/manting.blend` 保留兩個獨立場景和各自同名的 Collection。預設開啟 A3，從場景選單切換至 A1，以數字鍵盤 0 查看正上方的正交相機視角。

## 修改格局

依根目錄 `SPEC.md` 編輯 `units.A3` 或 `units.A1`，儲存後重跑相同指令。每戶西北角為原點，平面座標 `(x, z)` 對應 Blender 的 `(x, -z)`，高度沿 Blender Z 軸向上。

- 調整外框時同步更新 `width`、`depth`，讓相機涵蓋全戶。地板以西北角定位，`mat` 可填 wood、tile、bath、balcony 或 rug。拼接矩形時避免表面重疊。
- 用牆段兩端點定位，門洞須在牆段間留空。window 預留 0.9 公尺窗台及 0.35 公尺上楣，牆高需大於兩者總和。low 依 h 建立，省略時高 1.1 公尺。
- 家具以中心定位，設定正值尺寸 w、d、h，rot 使用弧度，color 使用六位十六進位色碼。門以關閉時的中心定位，沿局部負 X 端鉸鏈轉開 45 度。

## 已知限制與驗證

模型供格局示意，家具採基本幾何體，水龍頭等細節可能高於標示尺寸。沒有自動碰撞檢查、天花板或施工細節。玻璃用透明材質近似，GLB 不攜帶 Blender 世界環境光，檢視器需自行提供環境照明。

本機找不到 Blender。已通過 `python3 -m py_compile blender/build_blender.py`，並以模擬 bpy 和示意資料檢查幾何邏輯。尚未在 Blender 實跑或驗證輸出檔。
