// Throwaway local PostgreSQL cluster driven through psql (no Node driver needed).
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";

const root = new URL("../..", import.meta.url).pathname;

function binDir(): string {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const base = "/usr/lib/postgresql";
  const v = existsSync(base) ? readdirSync(base).sort((a, b) => Number(b) - Number(a))[0] : undefined;
  return v ? join(base, v, "bin") : "";
}

export interface Db {
  sql(query: string): string;
  /** Run one statement as a Postgres role with JWT claims, like PostgREST does. */
  as(role: "anon" | "authenticated" | "service_role", claims: object | null, query: string, headers?: object): Result;
  stop(): void;
}
export type Result = { ok: true; out: string } | { ok: false; code: string; message: string };

export const lit = (v: unknown): string =>
  v === null || v === undefined ? "null" : `'${String(v).replaceAll("'", "''")}'`;

export function startDb(): Db {
  const dir = mkdtempSync(join(tmpdir(), "sr-pg-"));
  const asRoot = userInfo().uid === 0;
  if (asRoot) { chmodSync(dir, 0o700); execFileSync("chown", ["postgres", dir]); }
  const bin = binDir();
  const run = (cmd: string, args: string[]) => {
    const exe = bin ? join(bin, cmd) : cmd;
    return asRoot
      ? execFileSync("su", ["postgres", "-s", "/bin/sh", "-c", [exe, ...args].map((a) => `'${a.replaceAll("'", `'\\''`)}'`).join(" ")], { cwd: dir, stdio: "pipe" })
      : execFileSync(exe, args, { cwd: dir, stdio: "pipe" });
  };
  const data = join(dir, "data");
  const port = String(20000 + Math.floor(Math.random() * 20000));
  run("initdb", ["-D", data, "-U", "postgres", "-A", "trust"]);
  run("pg_ctl", ["-D", data, "-w", "-l", join(dir, "log"), "-o", `-k ${dir} -p ${port} -c listen_addresses=`, "start"]);
  const psql = (input: string) =>
    spawnSync("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-h", dir, "-p", port, "-U", "postgres", "-d", "postgres"], { input, encoding: "utf8", maxBuffer: 20e6 });
  const sql = (query: string) => {
    const r = psql(query);
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trim();
  };
  const db: Db = {
    sql,
    as(role, claims, query, headers) {
      const r = psql(`begin;
select set_config('request.jwt.claims', ${lit(claims ? JSON.stringify(claims) : "")}, true) \\g /dev/null
select set_config('request.headers', ${lit(headers ? JSON.stringify(headers) : "")}, true) \\g /dev/null
set local role ${role};
${query};
commit;`);
      if (r.status === 0) return { ok: true, out: r.stdout.trim() };
      const m = /ERROR:\s+([0-9A-Z]{5}):\s+(.*)/.exec(r.stderr);
      return { ok: false, code: m?.[1] ?? "XX000", message: m?.[2] ?? r.stderr };
    },
    stop() {
      try { run("pg_ctl", ["-D", data, "-m", "immediate", "stop"]); } finally { rmSync(dir, { recursive: true, force: true }); }
    },
  };
  sql(readFile("tests/support/supabase_shim.sql"));
  for (const f of readdirSync(join(root, "supabase/migrations")).sort()) sql(readFile(`supabase/migrations/${f}`));
  return db;
}

import { readFileSync } from "node:fs";
function readFile(p: string) { return readFileSync(join(root, p), "utf8"); }
