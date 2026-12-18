你是三AI團隊的 Codex，負責「程序化材質貼圖」。工作目錄是本專案根目錄。
使用者反映 3D 賞屋畫面沒光影、很不真實。Muse 正在改光照系統，你負責材質質感。
產出（只新增 js/textures.js，不要改其他檔案）：
export function makeTextures(THREE) 回傳 { wood, woodDark, fabric, marble, tile, wall, rug, concrete, grass }
- 全部用 Canvas 程序化生成（無外部圖片），256 或 512px，wrap=RepeatWrapping，colorSpace=SRGB，
  anisotropy 4。每種貼圖要有可辨識的紋理但不要吵：木紋（年輪條紋+色差）、布紋（細織紋）、
  大理石（白底灰紋）、磁磚（格線+微色差）、牆面（極細噪點）、地毯（編織+邊框感）、
  水泥（噪點+污漬）、草地（綠色噪點）。
- 貼圖以「近白/中性」為主色，讓材質 color 乘上去還能染色（例如 fabric 用淺灰織紋）。
- 附 export function applyTexture(material, texture, repeatX, repeatY) 小工具（clone 貼圖設定 repeat）。
驗證 node --input-type=module --check 通過，回覆說明每種貼圖做法。不要 git commit。
