你是三AI團隊的 Claude，負責「格局判讀與建模資料」。工作目錄是本專案根目錄。
先讀 SPEC.md，再看 assets/plan-a3.jpg、assets/plan-a1.jpg、assets/plan-floor.jpg（三張格局圖照片）。
產出：
1. data/layout.json — 嚴格照 SPEC schema，A3 與 A1 兩戶都要完整：
   floors（分房間、標 label、mat 分 wood/tile/bath/balcony/rug）、walls（外牆/隔間牆/窗牆 kind=window 或 glass，門洞斷開留約0.9m缺口）、
   furniture 每戶至少25件（照傢俱配置圖：床、衣櫃、沙發、茶几、餐桌椅、廚房流理台/冰箱/爐台、衛浴馬桶/洗手台/淋浴/浴缸、書桌、洗衣機、電視櫃、植栽等，type 用 SPEC 列的，color 給溫暖木質/米白系色碼）、
   spawn 在玄關內側面向室內、tour 至少6個看點（含 note 一句話，繁體中文，講格局看點不要廣告話術）。
   尺寸對齊坪數（A3室內約57㎡、A1約77㎡），房間相對位置照圖：A3 主臥東北、次臥西北、客廳南、餐廳中北、廚房北、衛浴東南/東、陽台西北、彈性書房西南、玄關南；
   A1 主臥西北含浴缸衛浴、次臥北中、客廳東北、餐廳中、廚房南、書房/次臥南中、客衛南中東、長玄關東南進門。
   牆段座標要自洽：外框閉合、隔間牆接到外牆、門洞真的能走通（從 spawn 能走到每個房間）。
2. data/notes.md — 判讀說明：每戶房間配置、你推估的尺寸、哪些地方圖面看不清用推估。
寫完用 python3 -m json.tool 驗證 layout.json，並自己寫一小段檢查（家具數、牆數、tour數）把結果寫進回覆。
不要改 SPEC.md 以外的別人的檔案，不要 git commit。
