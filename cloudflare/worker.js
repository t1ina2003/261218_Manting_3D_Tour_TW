// Cloudflare mirror for the GitHub Pages site: edge-caches the static files
// so the tour also opens from workers.dev. Multiplayer uses manting-3d-relay.
const ORIGIN = "https://t1ina2003.github.io/261218_Manting_3D_Tour_TW";
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const cache = caches.default;
    const cacheKey = new Request(url.origin + path);
    let res = await cache.match(cacheKey);
    if (!res) {
      res = await fetch(ORIGIN + path, { cf: { cacheTtl: 300 } });
      if (res.ok) {
        res = new Response(res.body, res);
        res.headers.set("cache-control", "public, max-age=300");
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
      }
    }
    return res;
  },
};
