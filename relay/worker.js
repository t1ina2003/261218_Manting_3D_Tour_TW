/**
 * 縵庭吾境 3D 多人參觀 — WebSocket Relay (Cloudflare Worker + Durable Object)
 *
 * 規格參照專案根目錄 SPEC.md：
 * - GET /                          健康檢查（JSON）
 * - GET /room/<roomCode>           WebSocket 升級（query: name, unit）
 * - Durable Object (Room)          SQLite-backed 相容，使用 WebSocket Hibernation API
 *
 * 零外部套件依賴。
 */

const ALLOWED_EXACT_ORIGINS = new Set(["https://t1ina2003.github.io", "https://manting-3d-tour.t1ina2003.workers.dev"]);
const LOCALHOST_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(?::(\d{1,5}))?$/i;
const ROOM_CODE_RE = /^[A-Za-z0-9_-]{1,32}$/;
const ALLOWED_UNITS = new Set(["A3", "A1"]);

const MAX_NAME_CHARS = 16;
const MAX_CHAT_CHARS = 200;
const MAX_MESSAGE_BYTES = 4096;

const COLOR_PALETTE = [
  "#e74c3c",
  "#3498db",
  "#2ecc71",
  "#f39c12",
  "#9b59b6",
  "#1abc9c",
  "#e84393",
  "#00b894",
  "#fdcb6e",
  "#6c5ce7",
  "#e17055",
  "#0984e3",
];

const textEncoder = new TextEncoder();

/**
 * 檢查 Origin header：
 * - 無 Origin（如 Node/CLI 測試工具）：放行
 * - https://t1ina2003.github.io：放行
 * - http://localhost:* 或 http://127.0.0.1:*：放行
 * - 其他：拒絕（403）
 */
function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (ALLOWED_EXACT_ORIGINS.has(origin)) return true;

  const match = LOCALHOST_ORIGIN_RE.exec(origin);
  if (!match) return false;
  if (match[2] !== undefined) {
    const port = Number(match[2]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return false;
    }
  }
  return true;
}

function buildCorsHeaders(origin) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  };
  if (origin && isAllowedOrigin(origin)) {
    headers["access-control-allow-origin"] = origin;
    headers["vary"] = "Origin";
  }
  return headers;
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

/**
 * 移除不可見控制字元並依 Unicode code point 安全截斷長度
 */
function sanitizeText(value, maxChars) {
  if (typeof value !== "string") return "";
  // 移除 C0/DEL 控制字元，避免終端/日誌注入或破版
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  if (!cleaned) return "";
  const chars = Array.from(cleaned);
  return chars.length > maxChars ? chars.slice(0, maxChars).join("") : cleaned;
}

function normalizeUnit(value, fallback = "A3") {
  if (typeof value !== "string") return fallback;
  const upper = value.trim().toUpperCase();
  return ALLOWED_UNITS.has(upper) ? upper : fallback;
}

function getUtf8ByteLength(str) {
  // 快速路徑：UTF-16 length > 4096 必然超過 4096 bytes
  if (str.length > MAX_MESSAGE_BYTES) return str.length;
  return textEncoder.encode(str).byteLength;
}

function toPublicPeer(peer) {
  return {
    id: peer.id,
    name: peer.name,
    color: peer.color,
    unit: peer.unit,
    x: peer.x,
    z: peer.z,
    yaw: peer.yaw,
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (!isAllowedOrigin(origin)) {
      return jsonResponse({ ok: false, error: "Forbidden origin" }, 403);
    }

    const corsHeaders = buildCorsHeaders(origin);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          ...corsHeaders,
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-allow-headers": "Content-Type",
        },
      });
    }

    if (request.method !== "GET") {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405, corsHeaders);
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    // 健康檢查：GET /
    if (pathname === "/") {
      return jsonResponse(
        {
          ok: true,
          service: "manting-3d-tour-relay",
          protocol: "ws",
          endpoints: {
            health: "GET /",
            room: "GET /room/<roomCode>?name=<nickname>&unit=A3|A1",
          },
          limits: {
            roomCodeMaxLength: 32,
            nameMaxLength: MAX_NAME_CHARS,
            chatMaxLength: MAX_CHAT_CHARS,
            maxMessageBytes: MAX_MESSAGE_BYTES,
          },
        },
        200,
        corsHeaders
      );
    }

    // 房間連線：GET /room/<roomCode>
    if (pathname.startsWith("/room/")) {
      const roomCode = pathname.slice("/room/".length);
      if (!ROOM_CODE_RE.test(roomCode)) {
        return jsonResponse(
          {
            ok: false,
            error: "Invalid roomCode: must match ^[A-Za-z0-9_-]{1,32}$",
          },
          400,
          corsHeaders
        );
      }

      const upgrade = request.headers.get("Upgrade");
      if (!upgrade || upgrade.toLowerCase() !== "websocket") {
        return jsonResponse(
          { ok: false, error: "Expected Upgrade: websocket" },
          426,
          { ...corsHeaders, upgrade: "websocket" }
        );
      }

      const roomNamespace = env?.ROOM ?? env?.ROOMS;
      if (!roomNamespace) {
        return jsonResponse(
          { ok: false, error: "ROOM Durable Object binding is not configured" },
          500,
          corsHeaders
        );
      }

      const doId = roomNamespace.idFromName(roomCode);
      const stub = roomNamespace.get(doId);
      return stub.fetch(request);
    }

    return jsonResponse({ ok: false, error: "Not found" }, 404, corsHeaders);
  },
};

/**
 * Durable Object：單一房間的 WebSocket Relay
 *
 * 採用 SQLite-backed 相容寫法（不依賴外部套件）與 WebSocket Hibernation API：
 * - ctx.acceptWebSocket / ctx.getWebSockets
 * - ws.serializeAttachment / ws.deserializeAttachment
 * - webSocketMessage / webSocketClose / webSocketError
 */
export class Room {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.colorCursor = 0;
    this.leftIds = new Set();
  }

  async fetch(request) {
    const upgrade = request.headers.get("Upgrade");
    if (!upgrade || upgrade.toLowerCase() !== "websocket") {
      return jsonResponse(
        { ok: false, error: "Expected Upgrade: websocket" },
        426,
        { upgrade: "websocket" }
      );
    }

    const url = new URL(request.url);
    const existingPeers = this.#collectActivePeers();
    const existingIds = new Set(existingPeers.map((p) => p.id));

    const id = this.#generatePeerId(existingIds);
    const parsedName = sanitizeText(url.searchParams.get("name") ?? "", MAX_NAME_CHARS);
    const name = parsedName || `訪客-${id.slice(0, 4)}`;
    const unit = normalizeUnit(url.searchParams.get("unit"), "A3");
    const color = this.#pickNextColor(existingPeers);

    const peer = {
      id,
      name,
      color,
      unit,
      x: 0,
      z: 0,
      yaw: 0,
      left: false,
    };

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    // 使用 Hibernation API 接管 WebSocket，peer 狀態存於 attachment
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(peer);

    // 1. 送給新連線：hello（含伺服器分配 id 與房內既有 peers）
    try {
      server.send(
        JSON.stringify({
          t: "hello",
          id: peer.id,
          name: peer.name,
          color: peer.color,
          unit: peer.unit,
          peers: existingPeers.map(toPublicPeer),
        })
      );
    } catch {
      // 若在握手階段即中斷，交由後續 close/error 處理
    }

    // 2. 廣播給房內其他人：join
    this.#broadcast({ t: "join", peer: toPublicPeer(peer) }, server);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    // 僅接受文字 JSON 訊息
    if (typeof message !== "string") return;

    // 單則訊息 > 4KB 直接忽略
    if (getUtf8ByteLength(message) > MAX_MESSAGE_BYTES) return;

    let data;
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }

    if (!data || typeof data !== "object" || typeof data.t !== "string") {
      return;
    }

    const peer = ws.deserializeAttachment();
    if (!peer || peer.left) return;

    if (data.t === "pos") {
      const { x, z, yaw } = data;
      if (
        typeof x !== "number" ||
        typeof z !== "number" ||
        typeof yaw !== "number" ||
        !Number.isFinite(x) ||
        !Number.isFinite(z) ||
        !Number.isFinite(yaw)
      ) {
        return;
      }

      const unit = normalizeUnit(data.unit, peer.unit);
      peer.unit = unit;
      peer.x = x;
      peer.z = z;
      peer.yaw = yaw;
      ws.serializeAttachment(peer);

      // pos 只廣播給其他人，並由伺服器強制蓋上 id / name / color 防偽造
      this.#broadcast(
        {
          t: "pos",
          id: peer.id,
          name: peer.name,
          color: peer.color,
          unit: peer.unit,
          x: peer.x,
          z: peer.z,
          yaw: peer.yaw,
        },
        ws
      );
      return;
    }

    if (data.t === "chat") {
      const text = sanitizeText(data.text, MAX_CHAT_CHARS);
      if (!text) return;

      // chat 廣播給房內其他連線（發送者前端已本端顯示，避免重複），伺服器蓋 id/name/color 防偽造
      this.#broadcast({
        t: "chat",
        id: peer.id,
        name: peer.name,
        color: peer.color,
        text,
      }, ws);
    }
  }

  async webSocketClose(ws, code, reason) {
    this.#handleDisconnect(ws);
    try {
      const closeCode =
        code === 1000 || (typeof code === "number" && code >= 3000 && code <= 4999)
          ? code
          : 1000;
      ws.close(closeCode, typeof reason === "string" ? reason.slice(0, 120) : "Closed");
    } catch {
      // Socket 可能已關閉，忽略
    }
  }

  async webSocketError(ws) {
    this.#handleDisconnect(ws);
    try {
      ws.close(1011, "WebSocket error");
    } catch {
      // Socket 可能已關閉，忽略
    }
  }

  #handleDisconnect(ws) {
    let peer = null;
    try {
      peer = ws.deserializeAttachment();
    } catch {
      return;
    }
    if (!peer || !peer.id || peer.left || this.leftIds.has(peer.id)) {
      return;
    }

    peer.left = true;
    this.leftIds.add(peer.id);
    // 控制記憶體集合大小
    if (this.leftIds.size > 1000) {
      this.leftIds.clear();
      this.leftIds.add(peer.id);
    }

    try {
      ws.serializeAttachment(peer);
    } catch {
      // 忽略已關閉 socket 無法寫入 attachment 的情形
    }

    this.#broadcast({ t: "leave", id: peer.id }, ws);
  }

  #collectActivePeers() {
    const peers = [];
    for (const socket of this.ctx.getWebSockets()) {
      try {
        const att = socket.deserializeAttachment();
        if (att && att.id && !att.left) {
          peers.push(att);
        }
      } catch {
        // 忽略異常 attachment
      }
    }
    return peers;
  }

  #generatePeerId(existingIds) {
    for (let i = 0; i < 8; i++) {
      const candidate = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
      if (!existingIds.has(candidate)) return candidate;
    }
    return crypto.randomUUID();
  }

  #pickNextColor(existingPeers) {
    // 統計目前房內各顏色使用次數，即便 DO 從 hibernation 喚醒也能平順輪替
    const counts = new Map();
    for (const p of existingPeers) {
      counts.set(p.color, (counts.get(p.color) || 0) + 1);
    }

    let chosenIdx = this.colorCursor % COLOR_PALETTE.length;
    let minCount = Infinity;

    for (let i = 0; i < COLOR_PALETTE.length; i++) {
      const idx = (this.colorCursor + i) % COLOR_PALETTE.length;
      const count = counts.get(COLOR_PALETTE[idx]) || 0;
      if (count < minCount) {
        minCount = count;
        chosenIdx = idx;
        if (count === 0) break;
      }
    }

    this.colorCursor = (chosenIdx + 1) % COLOR_PALETTE.length;
    return COLOR_PALETTE[chosenIdx];
  }

  #broadcast(payload, excludeWs = null) {
    const encoded = JSON.stringify(payload);
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === excludeWs) continue;
      try {
        const att = socket.deserializeAttachment();
        if (att && att.left) continue;
        socket.send(encoded);
      } catch {
        // 單一連線失敗不影響其他連線廣播
      }
    }
  }
}
