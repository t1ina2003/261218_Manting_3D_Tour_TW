# 縵庭吾境 3D 多人參觀 — WebSocket Relay

本目錄包含多人連線中繼伺服器（[worker.js](worker.js)）與雙客戶端整合測試腳本（[test.mjs](test.mjs)），採用 **Cloudflare Worker + Durable Object（SQLite-backed 相容 / WebSocket Hibernation API）**，零外部套件依賴。

---

## 為什麼 GitHub Pages 需要外部 Relay？

GitHub Pages 僅提供**靜態檔案託管**（HTML / CSS / JS / 圖片等），無法執行常駐後端程式，也無法接收或維持有狀態的 WebSocket 連線。

本專案採前後端分離架構：
- **前端（GitHub Pages）**：負責 Three.js 3D 場景渲染、行走控制與 UI。
- **多人中繼（Cloudflare Worker + Durable Object）**：每個房間代碼 `roomCode` 透過 `idFromName(roomCode)` 對應到一個獨立的 Durable Object `Room` 實例，負責維護房內成員清單、位置同步廣播與聊天室轉發。

---

## 端點與連線參數

| 方法與路徑 | 用途 | 說明 |
| --- | --- | --- |
| `GET /` | 健康檢查 | 回傳 JSON（`{ ok: true, service, protocol, endpoints, limits }`） |
| `GET /room/<roomCode>?name=<暱稱>&unit=A3` | 進入多人房間 | 必須攜帶 `Upgrade: websocket` 標頭，否則回傳 `426 Upgrade Required` |

### 參數規格

| 參數 | 位置 | 規則 | 預設值 / 處理方式 |
| --- | --- | --- | --- |
| `roomCode` | Path | 僅允許英數字、`-`、`_`（`^[A-Za-z0-9_-]{1,32}$`） | 不合法回傳 `400 Bad Request` |
| `name` | Query | 暱稱字串，移除控制字元後截斷至 **16 字**（依 Unicode 字元計算） | 空值時自動指定 `訪客-<前4碼id>` |
| `unit` | Query | 戶型代碼，僅允許 `A3` 或 `A1`（不分大小寫） | 未提供或不合法時預設 `A3` |

伺服器連線建立時會自動分配：
- `id`：唯一連線識別碼（10 碼 hex 字串）。
- `color`：從內建 12 色高對比色盤輪替分配（即便 Durable Object 經過休眠喚醒，仍會優先挑選房內最少使用色避免撞色）。

---

## WebSocket 訊息協定表

所有訊息皆為 UTF-8 JSON 文字幀。

| `t`（型別） | 方向 | JSON 格式 | 廣播對象與行為說明 |
| --- | --- | --- | --- |
| `hello` | Server → 新連線 Client | `{"t":"hello","id":"a1b2c3d4e5","name":"Alice","color":"#e74c3c","unit":"A3","peers":[...]}` | 連線成功後立即發送給新成員；`peers` 為房內既有其他成員陣列（每筆含 `id,name,color,unit,x,z,yaw`）。 |
| `join` | Server → 同房其他 Client | `{"t":"join","peer":{"id":"...","name":"Bob","color":"#3498db","unit":"A1","x":0,"z":0,"yaw":0}}` | 新成員加入時廣播給房內所有**其他**連線。 |
| `pos` | Client → Server | `{"t":"pos","unit":"A3","x":3.5,"z":4.2,"yaw":1.57}` | 前端建議約每 `100ms`（且僅在位移/轉向時）送出一次；`x,z,yaw` 必須為有限數值（`Number.isFinite`）。 |
| `pos` | Server → 同房其他 Client | `{"t":"pos","id":"...","name":"Alice","color":"#e74c3c","unit":"A3","x":3.5,"z":4.2,"yaw":1.57}` | **只廣播給其他連線（不回傳給發送者）**；`id`/`name`/`color` 由伺服器以連線 attachment 強制覆寫防偽造，並更新該連線的最新位置與 `unit`。 |
| `chat` | Client → Server | `{"t":"chat","text":"客廳採光不錯！"}` | `text` 移除控制字元並截斷至 **200 字**；空字串忽略。 |
| `chat` | Server → 同房所有 Client | `{"t":"chat","id":"...","name":"Bob","color":"#3498db","text":"客廳採光不錯！"}` | 廣播給房內**所有**連線（含發送者作為伺服器確認回音，前端可直接以收到事件渲染或以 `id === myId` 區分）；`id`/`name`/`color` 由伺服器覆寫防偽造。 |
| `leave` | Server → 同房其他 Client | `{"t":"leave","id":"..."}` | 任一成員斷線（`webSocketClose` 或 `webSocketError`）時廣播給房內剩餘連線。 |

### Hibernation API 運作方式

`Room` Durable Object 使用 Cloudflare **WebSocket Hibernation API**：
- 連線建立時呼叫 `ctx.acceptWebSocket(server)`，並透過 `server.serializeAttachment(peer)` 將成員資料（`id`、`name`、`color`、`unit`、`x`、`z`、`yaw`）附掛於 WebSocket 上。
- 房間閒置時 Cloudflare 可自動休眠 DO 實例而不中斷 WebSocket 連線；當有訊息或斷線事件時，由 `webSocketMessage` / `webSocketClose` / `webSocketError` 喚醒並透過 `ctx.getWebSockets()` 與 `ws.deserializeAttachment()` 還原所有房內成員狀態。

---

## 部署方式

> 本專案由 Muse 統一部署，以下提供兩種等效部署方式（皆不需在 repo 寫入任何密鑰）。

### 方式一：使用 Wrangler CLI

建立 `wrangler.toml`（或在既有設定加入 Durable Object 區塊）：

```toml
name = "manting-3d-relay"
main = "relay/worker.js"
compatibility_date = "2025-05-01"

[[durable_objects.bindings]]
name = "ROOM"
class_name = "Room"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["Room"]
```

> **重要：為什麼必須使用 `new_sqlite_classes`？**
> Cloudflare 自 2025 年起於 **Workers Free 方案**開放 Durable Objects，但免費方案僅支援 **SQLite-backed Durable Objects**。在首次建立 `Room` 類別的 migration 中必須使用 `new_sqlite_classes = ["Room"]`（不可使用舊版 KV-backed 的 `new_classes`），否則在免費帳號部署會失敗。

執行部署：

```bash
npx wrangler deploy
```

### 方式二：透過 Cloudflare REST API 直接上傳（無需 Wrangler）

因為 `relay/worker.js` 為單檔 ES Module 且零外部依賴，可直接以 `multipart/form-data` 上傳至 Cloudflare Workers API（`ACCOUNT_ID` 與 `API_TOKEN` 請透過環境變數注入，切勿寫入程式碼或提交至 git）：

```bash
# 首次部署（含 SQLite DO migration）
curl -X PUT \
  "https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/workers/scripts/manting-3d-relay" \
  -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  -F 'metadata={
    "main_module": "worker.js",
    "compatibility_date": "2025-05-01",
    "bindings": [
      { "type": "durable_object_namespace", "name": "ROOM", "class_name": "Room" }
    ],
    "migrations": {
      "new_tag": "v1",
      "new_sqlite_classes": ["Room"]
    }
  };type=application/json' \
  -F 'worker.js=@relay/worker.js;type=application/javascript+module'
```

> 後續僅更新 `worker.js` 程式碼（未新增/更名 DO class）時，移除 `metadata` 中的 `migrations` 欄位即可（或使用 `old_tag` / `new_tag` 進行後續遷移）。

---

## 免費額度與限制（Cloudflare Free Plan 參考）

實際額度以 Cloudflare 官方最新公告為準，以下為免費方案典型限制與本專案使用評估：

| 項目 | Free Plan 參考額度 | 對本專案的影響與建議 |
| --- | --- | --- |
| Worker 請求數 | 每日 **100,000 次** | 每次進入房間僅 1 次 HTTP 升級請求（外加健康檢查）。 |
| Worker CPU 時間 | 單次請求 **10 ms** | 僅做路由與 Origin 驗證，耗時 < 1 ms。 |
| Durable Object 請求數 | 每日 **100,000 次** | 使用 Hibernation API 時，WebSocket 入站訊息會以 **20:1 比例**計入 DO 請求（約相當於每日 200 萬則訊息）。 |
| Durable Object 執行時間 | 每日 **13,000 GB-s** | 採用 Hibernation API，閒置連線不消耗 Duration，僅處理訊息瞬間計費。 |
| Durable Object SQLite 儲存 | **5 GB** | 本 relay 僅用 WebSocket attachment 暫存連線狀態，幾乎不佔用磁碟空間。 |
| 單一連線 attachment 上限 | **2 KB** | 每個 `peer` 物件僅約 120 bytes，遠低於上限。 |

**前端節流建議**：`pos` 同步頻率控制在 ~100ms（10 Hz），且僅在位置或視角確實變動時才發送（靜止不動時不送），可大幅延長免費額度使用時間。

---

## 濫用防護機制

1. **Origin 白名單驗證**
   - 允許：`https://t1ina2003.github.io`、`http://localhost:*`、`http://127.0.0.1:*`。
   - 無 `Origin` 標頭時放行（方便 `curl`、`relay/test.mjs` 等 CLI/自動化測試工具存取）。
   - 其他任何來源一律回傳 `403 Forbidden`。
2. **單則訊息大小上限（4 KB）**
   - 任何超過 `4096 bytes`（UTF-8）的 WebSocket 訊息會直接忽略，不進入 JSON 解析與廣播流程。
   - 非文字幀（如二進位 `ArrayBuffer`）與非法 JSON 直接忽略。
3. **欄位格式與長度限制**
   - `roomCode`：嚴格限制 `^[A-Za-z0-9_-]{1,32}$`，阻擋路徑遍歷與過長房號。
   - `name`：移除控制字元並截斷至 **16 字**。
   - `chat.text`：移除控制字元並截斷至 **200 字**，純空白訊息忽略。
   - `unit`：僅接受 `A3` / `A1`，其餘自動回退至合法預設值。
   - `pos` 座標：`x`、`z`、`yaw` 須為有限數值（過濾 `NaN` / `Infinity` / 非數值型別）。
4. **防身份偽造**
   - 客戶端在 `pos` 與 `chat` 中夾帶的任何 `id`、`name`、`color` 均不採信，廣播前一律由伺服器以該 WebSocket 的 attachment 資料覆寫。

---

## 語法檢查與測試

### 1. 語法檢查

```bash
# ES Module 語法檢查（若目錄無 package.json "type":"module"，worker.js 請加 --input-type=module）
node --input-type=module --check < relay/worker.js
node --check relay/test.mjs
```

### 2. 雙客戶端連線測試（需 Node.js 22+ 內建 WebSocket）

```bash
node relay/test.mjs wss://<your-worker>.workers.dev
# 或本機 wrangler dev：
node relay/test.mjs ws://127.0.0.1:8787
```

測試腳本會自動產生隨機房號、開啟 Alice（A3）與 Bob（A1）兩個連線，依序驗證 `hello`、`join`、`pos`（含防偽造與不回傳自己）、`chat`（含 >4KB 忽略與 200 字截斷）及 `leave`，成功印出 `PASS` 並回傳 exit code `0`，失敗印出 `FAIL` 並回傳 `1`。
