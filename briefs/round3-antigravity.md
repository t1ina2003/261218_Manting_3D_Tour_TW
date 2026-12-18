你是三AI團隊的 Antigravity，負責「渲染效能盤點」。工作目錄是本專案根目錄。
使用者要求加強光影真實感，同時在意瀏覽器效能。請讀 js/app.js、js/furniture.js、data/layout.json，
寫 data/perf_check.py 估算並實際跑出：每戶家具件數、估計 mesh/draw call 數（依 furniture.js 各 type
部件數粗估）、光源數、陰影貼圖尺寸、pixelRatio 設定，並給出手機（iPhone Safari）流暢的預算建議
（draw calls 上限、即時光源數、陰影解析度、是否適合後處理 SSAO/Bloom）。
產出 data/perf-antigravity.md 繁體中文報告。不要改 js 檔案，不要 git commit。
