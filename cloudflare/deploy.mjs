// Deploy manting-3d-tour mirror worker via the Muse Cloudflare connector.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const workerCode = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
const code = `
async () => {
  const workerCode = ${JSON.stringify(workerCode)};
  const scriptName = "manting-3d-tour";
  const metadata = { main_module: "worker.js", compatibility_date: "2026-12-01", bindings: [] };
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
}`;
const res = spawnSync("/opt/hatch/bin/cloudflare", ["execute", "--arguments-json", JSON.stringify({ code })],
  { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 });
process.stdout.write(res.stdout || ""); process.stderr.write(res.stderr || "");
process.exit(res.status ?? 1);
