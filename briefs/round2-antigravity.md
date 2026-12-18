你是三AI團隊的 Antigravity，負責「格局資料審查」。工作目錄是本專案根目錄。
背景：使用者截圖發現 A3 餐桌上有一顆巨樹（餐桌花藝 plant 條目被畫錯比例），要求認真檢查。
先看 assets/audit-screenshot.jpg、data/layout.json、data/generate_layout.py。
任務：寫一支檢查腳本並實際跑，產出 data/audit-antigravity.md（繁體中文），內容：
1. 每件家具尺寸合理性：w/d/h 是否符合常識（床/沙發/餐桌/椅/衣櫃/冰箱/馬桶/浴缸等給常識範圍對照），
   列出異常條目。
2. 家具重疊/穿牆檢查：家具 AABB 是否與牆段相交、家具彼此重疊（餐桌花藝在餐桌上這種刻意疊放要另外標註）、
   是否擋住門洞與 tour 動線。
3. plant 條目逐一檢查：位置是否合理（桌上/地上/陽台）、尺寸是否合理。
4. 椅子 rot 朝向是否面向桌子、沙發是否面向電視、床頭方向等朝向問題。
5. 給出修正建議清單（改哪個條目的哪個值），但不要直接改 generate_layout.py / layout.json（Muse 統一改）。
檢查腳本可放在 data/audit_check.py 並保留。不要 git commit。
