你是三AI團隊的 Codex，負責「Astra 式 Blender 程式建模」。工作目錄是本專案根目錄。
先讀 SPEC.md（layout.json schema 在裡面）。注意 data/layout.json 由 Claude 同時產出，可能還不存在或未完成——
你的腳本要在執行時讀它，不要把格局寫死在腳本裡；測試時若檔案不存在，就用你自己造的最小假資料驗證腳本邏輯（假資料放 blender/sample_layout.json，不要覆蓋 data/layout.json）。
產出：
1. blender/build_blender.py — 在 Blender 內執行（blender -b --python blender/build_blender.py）：
   讀 ../data/layout.json（路徑相對腳本或專案根，兩種都試），A3/A1 各建一個 Collection；
   座標轉換：layout x東 z南 → Blender x東 y北（y=-z）、z向上，單位公尺；
   牆段建 box（kind=window 做窗台+玻璃+上楣，glass 做落地玻璃+框，low 矮牆），地板依 mat 給材質色（木地板暖色、磁磚淺灰、衛浴深灰、陽台水泥），
   家具依 type 建簡化但有辨識度的模型（bed 有床頭板+枕頭、sofa 有靠背+扶手、table 桌面+腳、chair、desk、wardrobe、counter、fridge、tv、bath、toilet、sink、shower 玻璃、washer、plant 綠球+盆、rug 薄片、shelf、stove、door 門片半開），
   每戶加太陽光+環境光、俯瞰相機；匯出 blender/out/A3.glb、A1.glb（glTF binary）與 blender/out/manting.blend。
   腳本要能在無頭模式跑、重跑會先清場景、印出每戶物件數。只用 bpy + 標準函式庫。
2. blender/README.md — 繁體中文：為什麼用程式建模不用文生3D、怎麼跑（安裝 Blender 後的指令）、產出檔案、怎麼改 layout.json 重新產出、已知限制。
驗證：python3 -m py_compile blender/build_blender.py 通過；檢查本機有沒有 blender 指令（which blender），有就實際跑並回報產出，沒有就明說沒跑、只做語法與邏輯驗證，不要假裝跑過。
不要改別人的檔案，不要 git commit，不要碰密鑰。
