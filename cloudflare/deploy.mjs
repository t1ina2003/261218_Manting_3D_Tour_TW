// 主力部署到 Cloudflare：靜態檔案分批上傳 KV（避開單次指令長度上限），
// 再部署 manting-3d-tour Worker 綁定 KV。無密鑰，靠 Muse Cloudflare connector。
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root));
const FILES = [
  ["/index.html", read("index.html")],
  ["/js/app.js", read("js/app.js")],
  ["/js/furniture.js", read("js/furniture.js")],
  ["/js/textures.js", read("js/textures.js")],
  ["/data/layout.json", read("data/layout.json")],
  ["/assets/plan-a3.jpg", read("assets/small/plan-a3.jpg")],
  ["/assets/plan-a1.jpg", read("assets/small/plan-a1.jpg")],
  ["/assets/plan-floor.jpg", read("assets/small/plan-floor.jpg")],
];

function execute(code) {
  const res = spawnSync("/opt/hatch/bin/cloudflare",
    ["execute", "--arguments-json", JSON.stringify({ code })],
    { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
  if (res.status !== 0) { console.error(res.stdout, res.stderr); process.exit(1); }
  const outer = JSON.parse(res.stdout);
  return JSON.parse(outer.content[0].text);
}

// 1) KV namespace（重用或建立）
const ns = execute(`
async () => {
  const title = "manting-3d-tour-site";
  const list = await cloudflare.request({ method: "GET", path: \`/accounts/\${accountId}/storage/kv/namespaces\`, query: { per_page: 100 } });
  const found = (list.result || []).find(n => n.title === title);
  if (found) return { id: found.id, reused: true };
  const created = await cloudflare.request({ method: "POST", path: \`/accounts/\${accountId}/storage/kv/namespaces\`, body: { title } });
  return { id: created.result.id, reused: false };
}`);
console.log("KV namespace", ns);

// 2) 逐檔上傳（base64，Worker 端以 arrayBuffer 讀出即為原始 bytes 需先解碼——
//    這裡直接以 binary body 上傳，KV 存原始 bytes）
for (const [key, buf] of FILES) {
  const b64 = buf.toString("base64");
  const r = execute(`
async () => {
  const b64 = ${JSON.stringify(b64)};
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const res = await cloudflare.request({
    method: "PUT",
    path: \`/accounts/\${accountId}/storage/kv/namespaces/${ns.id}/values/${encodeURIComponent(key)}\`,
    body: bytes,
  });
  return { key: ${JSON.stringify(key)}, ok: !!res.success };
}`);
  console.log("uploaded", r, buf.length, "bytes");
}

// 3) 部署 Worker + KV binding + workers.dev
const workerCode = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
const deployed = execute(`
async () => {
  const workerCode = ${JSON.stringify(workerCode)};
  const scriptName = "manting-3d-tour";
  const metadata = {
    main_module: "worker.js", compatibility_date: "2026-12-01",
    bindings: [{ type: "kv_namespace", name: "SITE", namespace_id: ${JSON.stringify(ns.id)} }],
  };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("worker.js", new Blob([workerCode], { type: "application/javascript+module" }), "worker.js");
  const uploaded = await cloudflare.request({ method: "PUT", path: \`/accounts/\${accountId}/workers/scripts/\${scriptName}\`, body: form });
  let subdomainEnabled = null;
  try {
    const sub = await cloudflare.request({ method: "POST", path: \`/accounts/\${accountId}/workers/scripts/\${scriptName}/subdomain\`, body: { enabled: true } });
    subdomainEnabled = sub.result;
  } catch (e) { subdomainEnabled = { error: String(e && e.message || e) }; }
  let accountSubdomain = null;
  try {
    const acct = await cloudflare.request({ method: "GET", path: \`/accounts/\${accountId}/workers/subdomain\` });
    accountSubdomain = acct.result && acct.result.subdomain;
  } catch (e) { accountSubdomain = null; }
  return { script: uploaded.result && uploaded.result.id, subdomainEnabled, accountSubdomain,
           url: accountSubdomain ? \`https://\${scriptName}.\${accountSubdomain}.workers.dev\` : null };
}`);
console.log("deployed", deployed);
