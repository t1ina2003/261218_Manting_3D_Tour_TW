// 縵庭吾境 3D 多人參觀 — Cloudflare 主力部署
// 靜態檔案存在 KV（SITE binding，由 cloudflare/deploy.mjs 上傳），
// 即時多人連線走 manting-3d-relay（Worker + Durable Object）。
// KV 沒命中時 fallback 到 GitHub Pages（備援來源）。
const ORIGIN = "https://t1ina2003.github.io/261218_Manting_3D_Tour_TW";
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".png": "image/png",
};
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    if (env.SITE) {
      const hit = await env.SITE.get(path, { type: "arrayBuffer" });
      if (hit) {
        const ext = path.slice(path.lastIndexOf("."));
        return new Response(hit, {
          headers: {
            "content-type": TYPES[ext] || "application/octet-stream",
            "cache-control": ext === ".jpg" ? "public, max-age=86400" : "public, max-age=120",
          },
        });
      }
    }
    return fetch(ORIGIN + path);
  },
};
