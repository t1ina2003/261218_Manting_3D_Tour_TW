你是三AI團隊的 Codex（GPT-6.3-Astra），負責「家具造型美學重做」。工作目錄是本專案根目錄。
使用者批評 3D 賞屋網站美感太差。先讀 js/furniture.js（你上一版寫的）、js/app.js 的 helpers 簽名、
data/layout.json 家具清單。任務：重寫 js/furniture.js，讓家具從「方盒子」變成有設計感的家具：
- 圓角：可在 furniture.js 內 import three 與 three/addons/geometries/RoundedBoxGeometry.js
  （importmap 已有 three/addons/），沙發/床/椅/桌/櫃用圓角盒，半徑依尺寸比例。
- 比例與細節：沙發低背寬扶手+抱枕配色、床包覆式床頭+被子垂墜感（多層圓角盒）、
  餐椅弧形椅背、餐桌實木桌腳、衣櫃無把手溝槽/長虹玻璃門、電視牆格柵感、
  衛浴懸空浴櫃、廚房檯面瀑布邊。配色用低彩度大地色系（米/燕麥/胡桃木/橄欖/陶土點綴），
  尊重 f.color 作為主色但做明暗層次（tint/shade 你已有）。
- 保持介面不變：export buildFurniture(parent,f,{THREE,box,cyl,mat})，嚴格尊重 w/d/h/baseY/rot，
  rot 語意：0=正面朝南、+90°朝東、-90°朝西、180°朝北，g.rotation.y=f.rot。
  w=正面寬、d=深度。plant 分桌上小花藝/落地植栽（多層葉片，不要綠球）。
- 效能：單件部件 <=45，材質走 helpers 快取，圓角 segments 用 2-3。
只改 js/furniture.js，不要改其他檔案，不要 git commit。驗證 node --input-type=module --check 通過，
回覆說明每類家具的美學改法。
