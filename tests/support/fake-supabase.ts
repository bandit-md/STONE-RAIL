/** TEST ONLY: just enough of Supabase Auth and PostgREST /rpc, backed by the real migrated Postgres. */
import { randomUUID } from "node:crypto";
import { lit, world } from "./world";

export const ANON = "test-anon-key";
export const SERVICE = "test-service-key";
export const SUPABASE = "http://supabase.test";

export function fakeSupabase() {
  const w = world();
  const sessions = new Map<string, { id: string; email: string }>();
  const accounts = new Map<string, { id: string; email: string; password: string }>();
  function register(email: string, password: string) {
    const p = { id: randomUUID(), email, password };
    w.db.sql(`insert into auth.users values (${lit(p.id)}, ${lit(email)})`);
    accounts.set(email, p);
    return p;
  }
  function session(p: { id: string; email: string }) {
    const token = `h.${Buffer.from(JSON.stringify({ sub: p.id, n: randomUUID() })).toString("base64url")}.s`;
    sessions.set(token, p);
    return { access_token: token, refresh_token: p.email, expires_in: 3600 };
  }
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
  const sqlArg = (v: unknown) => v === null ? "null"
    : Array.isArray(v) ? lit(`{${v.map((x) => `"${String(x).replace(/["\\]/g, "\\$&")}"`).join(",")}}`)
    : typeof v === "object" ? lit(JSON.stringify(v)) : lit(v);

  const handle: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const bearer = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
    if (url.pathname.startsWith("/auth/v1/")) {
      const body = req.method === "POST" ? ((await req.json()) as Record<string, string>) : {};
      if (url.pathname === "/auth/v1/user") { const p = sessions.get(bearer); return p ? json({ id: p.id, email: p.email }) : json({}, 401); }
      if (url.pathname === "/auth/v1/signup") { register(body.email!, body.password!); return json({ id: "x" }); }
      if (url.pathname === "/auth/v1/logout") { sessions.delete(bearer); return json({}); }
      const p = accounts.get(body.email ?? body.refresh_token ?? "");
      return p && (body.refresh_token || p.password === body.password) ? json(session(p)) : json({ error_description: "Invalid login credentials" }, 400);
    }
    const fn = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname)?.[1];
    if (!fn) return json({}, 404);
    const args = Object.entries((await req.json()) as Record<string, unknown>).map(([k, v]) => `${k} => ${sqlArg(v)}`);
    const user = sessions.get(bearer);
    const role = bearer === SERVICE ? "service_role" : user ? "authenticated" : null;
    if (!role) return json({ code: "PGRST301", message: "JWT invalid" }, 401);
    const r = w.db.as(role, user ? { sub: user.id, email: user.email } : {}, `select public.${fn}(${args.join(", ")})`, { "x-correlation-id": req.headers.get("x-correlation-id") });
    return r.ok ? new Response(r.out) : json({ code: r.code, message: r.message }, r.code === "42501" ? 403 : 400);
  };
  return { ...w, fetch: handle, register, session };
}
