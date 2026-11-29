import type { Env } from "./env";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
const PG_STATUS: Record<string, [number, string]> = {
  "42501": [403, "forbidden"], "22023": [400, "invalid_request"], "22P02": [400, "invalid_request"], "23514": [400, "invalid_request"],
  "23503": [400, "invalid_reference"], "23505": [409, "conflict"], P0002: [404, "not_found"], PGRST301: [401, "unauthorised"],
};

export function supabase(env: Env, fetcher: typeof fetch, correlationId: string) {
  async function rpc<T>(fn: string, args: object, key: string, bearer: string): Promise<T> {
    const res = await fetcher(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: key, authorization: `Bearer ${bearer}`, "content-type": "application/json", "x-correlation-id": correlationId },
      body: JSON.stringify(args), signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as unknown;
    if (res.ok) return body as T;
    const e = (body ?? {}) as { code?: string; message?: string };
    const mapped = PG_STATUS[e.code ?? ""];
    // only messages raised deliberately by our functions are passed through
    if (mapped) throw new ApiError(mapped[0], mapped[1], ["42501", "22023", "P0002"].includes(e.code!) ? (e.message ?? mapped[1]) : mapped[1].replace("_", " "));
    if (res.status === 401) throw new ApiError(401, "unauthorised", "session is invalid or expired");
    console.error(JSON.stringify({ level: "error", correlationId, fn, status: res.status, code: e.code ?? null }));
    throw new ApiError(502, "upstream_error", "data service error");
  }
  return {
    asUser: <T>(jwt: string, fn: string, args: object = {}) => rpc<T>(fn, args, env.SUPABASE_ANON_KEY, jwt),
    asService: <T>(fn: string, args: object) => rpc<T>(fn, args, env.SUPABASE_SERVICE_ROLE_KEY, env.SUPABASE_SERVICE_ROLE_KEY),
    async user(jwt: string): Promise<{ id: string }> {
      const res = await fetcher(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${jwt}` }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new ApiError(401, "unauthorised", "session is invalid or expired");
      const u = (await res.json()) as { id?: string };
      if (!u.id) throw new ApiError(401, "unauthorised", "session is invalid or expired");
      return { id: u.id };
    },
  };
}
export type Supabase = ReturnType<typeof supabase>;
