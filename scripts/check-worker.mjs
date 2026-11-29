// Bundles the Worker the way wrangler does and smoke-tests the bundle.
import { build } from "esbuild";
import assert from "node:assert/strict";
const r = await build({ entryPoints: ["apps/edge-api/src/index.ts"], bundle: true, format: "esm", platform: "neutral", target: "es2022", tsconfig: "tsconfig.json", mainFields: ["module", "main"], conditions: ["workerd", "browser"], write: false });
const code = r.outputFiles[0].text;
const worker = (await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`)).default;
const res = await worker.fetch(new Request("https://api.test/api/health"), { ENVIRONMENT: "dev", ALLOWED_ORIGINS: "" });
assert.deepEqual(await res.json(), { ok: true, environment: "dev", execution_enabled: false });
console.log(`worker bundle ok (${Math.round(code.length / 1024)} KiB unminified)`);
