// Repository guard: secrets, unsafe DOM sinks, signing/broadcast code, and a clean public bundle.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).split("\0").filter((f) => f && f !== "scripts/guard.mjs" && existsSync(f));
const problems = [];
const secrets = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/, /\bsb_secret_[A-Za-z0-9]{10,}/, /\bsr_agt_[0-9a-f]{64}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/, /\bsk_live_[A-Za-z0-9]{10,}/, /api-key=[0-9a-f-]{20,}/i, /\[\s*(\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/];
const source = /^(apps|packages)\/.*\.(ts|tsx|mjs)$/;
const banned = [[/dangerouslySetInnerHTML|\.innerHTML\s*=|insertAdjacentHTML|\beval\(|new Function\(/, "unsafe DOM or code sink"],
  [/signTransaction|signAllTransactions|secretKey|fromSecretKey|sendRawTransaction|sendBundle/, "signing or broadcast code"]];
for (const f of files) {
  if (/(^|\/)(\.env(\..+)?|\.dev\.vars)$/.test(f) && !f.endsWith(".example")) problems.push(`${f}: secret file must not be committed`);
  const text = readFileSync(f, "utf8");
  for (const re of secrets) if (re.test(text)) problems.push(`${f}: looks like a secret (${re.source.slice(0, 30)})`);
  if (source.test(f)) for (const [re, why] of banned) if (re.test(text)) problems.push(`${f}: ${why}`);
  if (/^apps\/web\/|^packages\/ui\//.test(f) && /SERVICE_ROLE|SOLANA_RPC_URL|INGEST_SECRET/.test(text)) problems.push(`${f}: server secret referenced in browser code`);
}
const dist = "apps/web/dist";
if (existsSync(dist)) {
  for (const f of readdirSync(dist)) {
    // build.mjs legitimately names "service_role" when refusing it; it is not part of the bundle
    if (/SERVICE_ROLE|INGEST_SECRET|SOLANA_RPC_URL|sb_secret_/.test(readFileSync(`${dist}/${f}`, "utf8"))) problems.push(`${dist}/${f}: server secret in bundle`);
  }
} else if (process.argv.includes("--require-dist")) problems.push("bundle not built");
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log(`guard passed: ${files.length} files`);
