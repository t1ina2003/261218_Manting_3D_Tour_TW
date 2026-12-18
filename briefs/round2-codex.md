你是三AI團隊的 Codex，負責「家具模型細緻化」。工作目錄是本專案根目錄。
背景：使用者截圖發現餐桌花藝被畫成一顆巨樹（plant builder 寫死尺寸、忽略 layout 的 w/d/h），
要求家具模型刻畫細緻一點。先看 assets/audit-screenshot.jpg 與 js/app.js 現有 buildFurniture。
產出（只新增一個檔案，不要改 js/app.js，Muse 整合）：
js/furniture.js — ES module，export function buildFurniture(parent, f, helpers)
helpers = { THREE, box, cyl, mat }，簽名與 app.js 現有 box(parent,w,h,d,x,y,z,color,opts)、
cyl(parent,r1,r2,h,x,y,z,color,seg)、mat(color,rough,metal) 相同；回傳 group。
要求：
- 全部 type 都要：bed sofa table chair desk wardrobe counter fridge tv bath toilet sink shower washer stove plant rug shelf island door。
- 嚴格尊重 f.w/f.d/f.h/f.color/f.rot：所有部件尺寸由 w/d/h 推導，禁止寫死絕對尺寸造成比例失真
  （座高、檯面高這類人體工學常數可以，但要 clamp 在 h 之內）。
- plant 分兩種：h<=0.65 是桌上小盆栽/花藝（小花瓶+幾片葉+小花，總高=h，放在 y=0 起算，
  呼叫端會把它放在桌上——注意：layout 裡餐桌花藝的 y 是地面，Muse 會改資料給它 baseY 欄位；
  若 f.baseY 存在，group.position.y = f.baseY）；h>0.65 是落地植栽（盆+莖+多層葉片球/錐，
  不要一顆完美綠球，要有層次：3-5 個大小不一的葉團、顏色深淺變化）。
- 細緻化重點：bed（床架/床墊/被子摺邊/枕頭/床頭板）、sofa（座墊縫線感/靠墊/抱枕/腳）、
  chair（椅背弧度用多片/椅腳）、table（桌腳/橫撐）、desk（抽屜把手/螢幕/鍵盤）、
  wardrobe/shelf（門片/把手/書本色塊）、counter（櫃門/把手/檯面）、fridge（門縫/把手）、
  tv（電視櫃/螢幕微光）、bath（缸沿/水面/龍頭）、toilet（水箱/座圈）、sink（檯面/盆/龍頭/鏡子）、
  shower（玻璃/蓮蓬頭/地漏）、washer（圓門/旋鈕）、stove（爐口/旋鈕/烤箱門）、rug（邊框）、door（門片/把手/門框）。
- 效能：單件家具部件數控制在 40 以內，共用 helpers 的材質快取。
驗證：node --input-type=module --check < js/furniture.js 通過，並在回覆說明每類家具做了什麼細節。
不要 git commit，不要改別人的檔案。
