import { sha256Hex } from "@stone-rail/shared";

const TOKEN = /^Bearer (sr_agt_[0-9a-f]{64})$/;
/** Extracts a well-formed agent token and returns only its hash; plaintext goes no further. */
export async function agentTokenHash(authorization: string | null): Promise<string | null> {
  const m = TOKEN.exec(authorization ?? "");
  return m ? sha256Hex(m[1]!) : null;
}
/** HTTP status for a denial code returned by the database policy decision point. */
export function denialStatus(code: string): number {
  if (code === "invalid_token") return 401;
  if (code === "rate_limited") return 429;
  if (code === "agent_not_found") return 404;
  if (code === "idempotency_conflict") return 409;
  if (code === "simulations_disabled") return 503;
  return 403;
}
/** Constant-time comparison via fixed-length digests. */
export async function secretEquals(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
/** Best-effort per-isolate limiter that protects the edge. The authoritative per-token limit is in Postgres. */
export class RateLimiter {
  private readonly hits = new Map<string, { start: number; count: number }>();
  constructor(private readonly limit: number, private readonly windowMs = 60_000, private readonly maxKeys = 10_000) {}
  allow(key: string, now = Date.now()): boolean {
    const h = this.hits.get(key);
    if (!h || now - h.start >= this.windowMs) {
      if (this.hits.size >= this.maxKeys) this.hits.delete(this.hits.keys().next().value!);
      this.hits.set(key, { start: now, count: 1 });
      return true;
    }
    return ++h.count <= this.limit;
  }
}
