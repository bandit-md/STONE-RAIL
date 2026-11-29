// Static build for Cloudflare Pages. Only PUBLIC values may reach the bundle.
import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const out = process.env.OUT_DIR ?? here("./dist");
const env = {
  environment: process.env.PUBLIC_ENVIRONMENT ?? "demo",
  apiUrl: (process.env.PUBLIC_API_URL ?? "").replace(/\/$/, ""),
  supabaseUrl: (process.env.PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, ""),
  supabaseAnonKey: process.env.PUBLIC_SUPABASE_ANON_KEY ?? "",
};
if (!["demo", "dev", "prod"].includes(env.environment)) throw new Error("PUBLIC_ENVIRONMENT must be demo, dev or prod");
const set = [env.apiUrl, env.supabaseUrl, env.supabaseAnonKey].filter(Boolean).length;
if (set !== 0 && set !== 3) throw new Error("set all of PUBLIC_API_URL, PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_ANON_KEY, or none");
if (env.environment !== "demo" && set !== 3) throw new Error(`a ${env.environment} build needs the three PUBLIC_ connection values`);
const key = env.supabaseAnonKey;
const role = key.split(".")[1] ? Buffer.from(key.split(".")[1], "base64url").toString() : "";
if (key.startsWith("sb_secret_") || role.includes("service_role")) throw new Error("refusing to build: a server secret was given as the anon key");

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({ entryPoints: [here("./src/main.tsx")], bundle: true, minify: true, format: "esm", target: "es2022", jsx: "automatic",
  tsconfig: here("../../tsconfig.json"), define: { "process.env.NODE_ENV": '"production"' }, outfile: `${out}/app.js`, legalComments: "none" });
await writeFile(`${out}/app.css`, (await readFile(here("../../packages/ui/src/tokens.css"), "utf8")) + (await readFile(here("./src/app.css"), "utf8")));
await writeFile(`${out}/config.js`, `window.STONE_RAIL_CONFIG=${JSON.stringify(env)};\n`);
await cp(here("./public/index.html"), `${out}/index.html`);
const connect = ["'self'", ...[env.apiUrl, env.supabaseUrl].filter(Boolean).map((u) => new URL(u).origin)].join(" ");
await writeFile(`${out}/_headers`, `/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src ${connect}; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Strict-Transport-Security: max-age=31536000; includeSubDomains
`);
await writeFile(`${out}/_redirects`, "/* /index.html 200\n");
console.log(`built ${out} (${env.environment}${set ? ", connected" : ", demo only"})`);
