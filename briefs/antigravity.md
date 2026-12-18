你是三AI團隊的 Antigravity，負責「多人連線 relay」。工作目錄是本專案根目錄。
先讀 SPEC.md 裡的協定段落。背景：前端放 GitHub Pages（靜態），多人連線靠 Cloudflare Worker + Durable Object WebSocket relay。
產出：
1. relay/worker.js — Cloudflare Worker module 格式，export default { fetch } 與 export class Room（Durable Object，SQLite-backed 相容寫法）：
   路由 GET / 健康檢查回 JSON；GET /room/<roomCode> 且 Upgrade: websocket 才升級，roomCode 限英數-底線、長度<=32；
   連線 query 帶 name（截斷16字）與 unit（A3/A1）；伺服器分配 id、顏色（從色盤輪替）；
   訊息協定照 SPEC：hello/join/leave/pos/chat；pos 只廣播給其他人並由伺服器蓋上 id/name/color 防偽造；
   chat text 截斷200字；單則訊息 >4KB 忽略；origin 檢查：允許 https://t1ina2003.github.io、http://localhost:*、http://127.0.0.1:*，無 origin 放行（測試工具），其他 origin 回 403；
   DO 用 ctx.acceptWebSocket / getWebSockets 的 hibernation API（webSocketMessage/webSocketClose），peer 資料存 attachment，斷線廣播 leave。
   不要用任何外部套件。
2. relay/test.mjs — node 內建 WebSocket 雙客戶端測試：參數 argv[2] 是 base ws url（例 wss://xxx.workers.dev），
   連同一房間、驗證 hello/join/pos/chat/leave 都收到，印 PASS/FAIL 並以 exit code 表示。
3. relay/README.md — 繁體中文：協定表、為什麼 Pages 需要外部 relay、部署方式（wrangler 或 API，含 DO migration new_sqlite_classes 說明）、免費額度與限制、濫用防護（訊息大小/長度/origin）。
驗證：node --check relay/worker.js 與 relay/test.mjs 語法通過（module 格式若 --check 不支援就用 node --input-type=module --check 或等效方法並說明）。
不要真的部署（Muse 統一部署）、不要改別人的檔案、不要 git commit、不要碰密鑰。
