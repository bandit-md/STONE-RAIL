/** Builds the web app and serves it, optionally with the Worker and fake Supabase over real HTTP. */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../apps/edge-api/src/app";
import { ANON, fakeSupabase, SERVICE, SUPABASE } from "./fake-supabase";

const root = new URL("../..", import.meta.url).pathname;
const freePort = () => new Promise<number>((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => r(p)); }); });

async function serveWeb(env: Record<string, string>, port: number): Promise<ChildProcess> {
  const dir = mkdtempSync(join(tmpdir(), "sr-web-"));
  execFileSync("node", ["apps/web/build.mjs"], { cwd: root, env: { ...process.env, ...env, OUT_DIR: dir }, stdio: "pipe" });
  const child = spawn("node", ["scripts/serve.mjs", dir, String(port)], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((r) => child.stdout!.once("data", r));
  return child;
}
export async function demoStack() {
  const port = await freePort();
  const web = await serveWeb({}, port);
  return { url: `http://127.0.0.1:${port}`, stop: () => void web.kill() };
}
export async function liveStack() {
  const [webPort, apiPort] = [await freePort(), await freePort()];
  const url = `http://127.0.0.1:${webPort}`, apiUrl = `http://127.0.0.1:${apiPort}`;
  const sb = fakeSupabase();
  const app = createApp({ fetch: sb.fetch, limit: 10_000 });
  const env = { ENVIRONMENT: "dev" as const, ALLOWED_ORIGINS: url, SUPABASE_URL: SUPABASE, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE };
  const api: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
    const request = new Request(apiUrl + req.url, { method: req.method!, headers: req.headers as Record<string, string>, body: chunks.length ? Buffer.concat(chunks) : null });
    let response: Response;
    if (req.url!.startsWith("/auth/")) {
      response = req.method === "OPTIONS" ? new Response(null, { status: 204 }) : await sb.fetch(`${SUPABASE}${req.url}`, { method: req.method!, headers: request.headers, body: chunks.length ? Buffer.concat(chunks) : null });
      response = new Response(response.body, response);
      response.headers.set("access-control-allow-origin", url); response.headers.set("access-control-allow-headers", "apikey,authorization,content-type");
    } else response = await app(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((r) => api.listen(apiPort, "127.0.0.1", r));
  const web = await serveWeb({ PUBLIC_ENVIRONMENT: "dev", PUBLIC_API_URL: apiUrl, PUBLIC_SUPABASE_URL: apiUrl, PUBLIC_SUPABASE_ANON_KEY: ANON }, webPort);
  return { url, sb, stop: () => { web.kill(); api.closeAllConnections(); api.close(); sb.db.stop(); } };
}
