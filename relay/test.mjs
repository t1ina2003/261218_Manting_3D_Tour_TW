#!/usr/bin/env node
/**
 * 縵庭吾境 3D 多人參觀 Relay — 雙客戶端整合測試（Node 內建 WebSocket，零外部依賴）
 *
 * 用法：
 *   node relay/test.mjs wss://<your-worker>.workers.dev
 *   node relay/test.mjs ws://127.0.0.1:8787
 *
 * 驗證項目：
 *   1. hello：A 連線收到 hello；B 連線收到 hello（peers 含 A）
 *   2. join ：A 收到 B 的 join 事件（含伺服器分配 color）
 *   3. pos  ：A 送出含偽造欄位的 pos，B 收到伺服器覆寫後的 pos，且 A 不會收到自己的 pos
 *   4. chat ：B 送出 chat，A 收到；A 送出 >4KB 訊息被忽略、250 字 chat 被截斷為 200 字
 *   5. leave：B 斷線後，A 收到 B 的 leave 事件
 */

import assert from "node:assert/strict";

const STEP_TIMEOUT_MS = 10_000;

function usageAndExit() {
  console.error("Usage: node relay/test.mjs <base-ws-url>");
  console.error("Example: node relay/test.mjs wss://manting-relay.example.workers.dev");
  console.error("FAIL: missing or invalid base ws url argument");
  process.exit(1);
}

if (typeof globalThis.WebSocket !== "function") {
  console.error("FAIL: Node built-in WebSocket is not available (requires Node 22+)");
  process.exit(1);
}

const rawArg = process.argv[2];
if (!rawArg) usageAndExit();

let baseUrl = rawArg.trim().replace(/\/+$/, "");
if (!/^wss?:\/\/[^/\s]+/i.test(baseUrl)) {
  console.error(`Invalid WebSocket base URL: ${rawArg}`);
  usageAndExit();
}

class TestClient {
  constructor(label, url) {
    this.label = label;
    this.url = url;
    this.ws = null;
    this.queue = [];
    this.waiters = [];
    this.closed = false;
  }

  connect(timeoutMs = STEP_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      const timer = setTimeout(() => {
        reject(new Error(`[${this.label}] connect timeout (${timeoutMs}ms)`));
      }, timeoutMs);

      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve();
      });

      ws.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error(`[${this.label}] WebSocket error while connecting to ${this.url}`));
      });

      ws.addEventListener("message", (event) => {
        if (typeof event.data !== "string") return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        this.#enqueue(msg);
      });

      ws.addEventListener("close", () => {
        this.closed = true;
      });
    });
  }

  #enqueue(msg) {
    for (let i = 0; i < this.waiters.length; i++) {
      const waiter = this.waiters[i];
      if (waiter.predicate(msg)) {
        this.waiters.splice(i, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(msg);
        return;
      }
    }
    this.queue.push(msg);
  }

  waitFor(predicate, description, timeoutMs = STEP_TIMEOUT_MS) {
    const idx = this.queue.findIndex(predicate);
    if (idx !== -1) {
      const [found] = this.queue.splice(idx, 1);
      return Promise.resolve(found);
    }

    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, timer: null };
      waiter.timer = setTimeout(() => {
        const pos = this.waiters.indexOf(waiter);
        if (pos !== -1) this.waiters.splice(pos, 1);
        reject(new Error(`[${this.label}] timeout waiting for ${description}`));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  hasQueued(predicate) {
    return this.queue.some(predicate);
  }

  sendJson(obj) {
    this.ws.send(JSON.stringify(obj));
  }

  sendRaw(str) {
    this.ws.send(str);
  }

  close(code = 1000, reason = "test done") {
    if (!this.ws || this.closed) return;
    try {
      this.ws.close(code, reason);
    } catch {
      // ignore close errors during cleanup
    }
  }
}

async function run() {
  const roomCode = `test_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const urlA = `${baseUrl}/room/${roomCode}?name=${encodeURIComponent("Alice")}&unit=A3`;
  const urlB = `${baseUrl}/room/${roomCode}?name=${encodeURIComponent("Bob")}&unit=A1`;

  console.log(`Target: ${baseUrl}`);
  console.log(`Room  : ${roomCode}`);

  const clientA = new TestClient("ClientA", urlA);
  const clientB = new TestClient("ClientB", urlB);

  try {
    // 1. Client A 連線並收到 hello
    await clientA.connect();
    const helloA = await clientA.waitFor((m) => m.t === "hello", "hello (A)");
    assert.equal(typeof helloA.id, "string", "helloA.id should be string");
    assert.ok(helloA.id.length > 0, "helloA.id should be non-empty");
    assert.ok(Array.isArray(helloA.peers), "helloA.peers should be array");
    assert.equal(helloA.peers.length, 0, "first client should see 0 existing peers");
    console.log(`[OK] hello (A): id=${helloA.id}, color=${helloA.color ?? "n/a"}`);

    // 2. Client B 連線 -> B 收到 hello（含 A），A 收到 B 的 join
    await clientB.connect();
    const [helloB, joinOnA] = await Promise.all([
      clientB.waitFor((m) => m.t === "hello", "hello (B)"),
      clientA.waitFor((m) => m.t === "join", "join (B -> A)"),
    ]);

    assert.equal(typeof helloB.id, "string", "helloB.id should be string");
    assert.notEqual(helloB.id, helloA.id, "A and B should have distinct ids");
    assert.ok(
      Array.isArray(helloB.peers) && helloB.peers.some((p) => p.id === helloA.id),
      "helloB.peers should contain Client A"
    );

    assert.ok(joinOnA.peer && typeof joinOnA.peer === "object", "join should include peer object");
    assert.equal(joinOnA.peer.id, helloB.id, "join.peer.id should match helloB.id");
    assert.equal(joinOnA.peer.name, "Bob", "join.peer.name should be Bob");
    assert.equal(joinOnA.peer.unit, "A1", "join.peer.unit should be A1");
    assert.equal(typeof joinOnA.peer.color, "string", "join.peer.color should be string");
    if (helloA.color) {
      assert.notEqual(joinOnA.peer.color, helloA.color, "B should get a different palette color than A");
    }
    console.log(`[OK] hello (B) & join: B id=${helloB.id}, color=${joinOnA.peer.color}`);

    // 3. pos 廣播（含防偽造檢查與不回傳給自己）
    clientA.sendJson({
      t: "pos",
      id: "SPOOFED_ID",
      name: "SpoofedName",
      color: "#000000",
      unit: "A3",
      x: 3.5,
      z: 4.2,
      yaw: 1.57,
    });

    const posOnB = await clientB.waitFor((m) => m.t === "pos", "pos (A -> B)");
    assert.equal(posOnB.id, helloA.id, "server must overwrite pos.id");
    assert.equal(posOnB.name, "Alice", "server must overwrite pos.name");
    assert.notEqual(posOnB.color, "#000000", "server must overwrite pos.color");
    assert.equal(posOnB.unit, "A3", "pos.unit mismatch");
    assert.equal(posOnB.x, 3.5, "pos.x mismatch");
    assert.equal(posOnB.z, 4.2, "pos.z mismatch");
    assert.equal(posOnB.yaw, 1.57, "pos.yaw mismatch");
    console.log(`[OK] pos (A -> B): server-stamped id=${posOnB.id}, name=${posOnB.name}, color=${posOnB.color}`);

    // 4. chat 廣播
    const chatText = "你好，來看 A1 戶！";
    clientB.sendJson({ t: "chat", id: "FAKE", name: "Fake", text: chatText });

    const chatOnA = await clientA.waitFor(
      (m) => m.t === "chat" && m.id === helloB.id,
      "chat (B -> A)"
    );
    assert.equal(chatOnA.name, "Bob", "server must stamp chat.name");
    assert.equal(chatOnA.text, chatText, "chat text mismatch");
    // 在收到後續 B->A 訊息後，確認 A 從未收到自己的 pos 回音
    assert.equal(
      clientA.hasQueued((m) => m.t === "pos" && m.id === helloA.id),
      false,
      "sender must not receive own pos echo"
    );
    console.log(`[OK] chat (B -> A): "${chatOnA.text}" (no pos self-echo verified)`);

    // 4b. 單則 >4KB 忽略 + chat 200 字截斷驗證
    const oversizedPayload = JSON.stringify({ t: "chat", text: "X".repeat(5000) });
    clientA.sendRaw(oversizedPayload);

    const longText = "測".repeat(250);
    clientA.sendJson({ t: "chat", text: longText });

    const truncatedChatOnB = await clientB.waitFor(
      (m) => m.t === "chat" && m.id === helloA.id,
      "truncated chat (A -> B)"
    );
    assert.equal(
      Array.from(truncatedChatOnB.text).length,
      200,
      "chat text over 200 chars must be truncated to 200 chars"
    );
    assert.equal(truncatedChatOnB.text, "測".repeat(200), "truncated chat content mismatch");
    console.log("[OK] abuse guards: >4KB ignored, 250-char chat truncated to 200 chars");

    // 5. Client B 斷線 -> A 收到 leave
    clientB.close(1000, "bye");
    const leaveOnA = await clientA.waitFor(
      (m) => m.t === "leave" && m.id === helloB.id,
      "leave (B -> A)"
    );
    assert.equal(leaveOnA.id, helloB.id, "leave.id should match helloB.id");
    console.log(`[OK] leave (B -> A): id=${leaveOnA.id}`);

    clientA.close(1000, "done");
    console.log("PASS");
    process.exit(0);
  } catch (err) {
    clientA.close(1000, "fail");
    clientB.close(1000, "fail");
    console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

run();
