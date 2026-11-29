/** Read-only JSON-RPC client. Any method outside this list is refused, including sendTransaction. */
export const READ_ONLY_METHODS = ["getSlot", "getHealth", "getAccountInfo", "getLatestBlockhash", "simulateTransaction"] as const;
export type ReadMethod = (typeof READ_ONLY_METHODS)[number];
export class RpcError extends Error {
  constructor(message: string, readonly kind: "refused" | "timeout" | "rate_limited" | "unavailable" | "rpc") { super(message); }
}
export interface RpcOptions { url: string; fetch?: typeof fetch; timeoutMs?: number; retries?: number; backoffMs?: number }

export function createRpc(o: RpcOptions) {
  const doFetch = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  return async function rpc<T>(method: ReadMethod, params: unknown[] = []): Promise<T> {
    if (!(READ_ONLY_METHODS as readonly string[]).includes(method)) throw new RpcError(`method ${method} is not permitted`, "refused");
    let last = new RpcError("RPC unavailable", "unavailable");
    for (let attempt = 0; attempt <= (o.retries ?? 2); attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, (o.backoffMs ?? 250) * 2 ** (attempt - 1)));
      try {
        const res = await doFetch(o.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(o.timeoutMs ?? 8000) });
        if (res.status === 429) { last = new RpcError("RPC rate limited", "rate_limited"); continue; }
        if (res.status >= 500) { last = new RpcError(`RPC HTTP ${res.status}`, "unavailable"); continue; }
        if (!res.ok) throw new RpcError(`RPC HTTP ${res.status}`, "rpc");
        const body = (await res.json()) as { result?: T; error?: { message?: string } };
        if (body.error || body.result === undefined) throw new RpcError(body.error?.message ?? "empty RPC result", "rpc");
        return body.result;
      } catch (e) {
        if (e instanceof RpcError) throw e;
        // never surface the underlying error: it can contain the credentialed RPC URL
        last = (e as Error).name === "TimeoutError" ? new RpcError("RPC timed out", "timeout") : new RpcError("RPC unavailable", "unavailable");
      }
    }
    throw last;
  };
}
