// Local preview that applies the same _headers and SPA fallback as Cloudflare Pages.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
const dir = resolve(process.argv[2] ?? "apps/web/dist");
const port = Number(process.argv[3] ?? process.env.PORT ?? 4173);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };
const headers = Object.fromEntries((await readFile(join(dir, "_headers"), "utf8")).split("\n").filter((l) => l.startsWith("  ")).map((l) => { const i = l.indexOf(":"); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
createServer(async (req, res) => {
  const path = normalize(new URL(req.url, "http://x").pathname);
  let file = join(dir, path), body;
  try { if (path === "/" || path.startsWith("/_")) throw 0; body = await readFile(file); }
  catch { file = join(dir, "index.html"); body = await readFile(file); }
  // HSTS is meaningless over plain http
  const { "Strict-Transport-Security": _, ...h } = headers;
  res.writeHead(200, { ...h, "content-type": types[extname(file)] ?? "application/octet-stream" }); res.end(body);
}).listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}`));
