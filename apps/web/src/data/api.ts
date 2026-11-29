import type { DataSource } from "./source";
import type { Auth } from "./auth";

export function apiSource(base: string, auth: Pick<Auth, "token">, fetcher: typeof fetch = (...a) => fetch(...a)): DataSource {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await auth.token();
    let res: Response;
    try {
      res = await fetcher(base + path, { method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? null : JSON.stringify(body) });
    } catch { throw new Error("Cannot reach the API. Check your connection and try again."); }
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    if (!res.ok || data === null) throw new Error(data?.error?.message ?? `Request failed (${res.status})`);
    return data as T;
  }
  const done = async (p: Promise<unknown>) => { await p; };
  const e = encodeURIComponent;
  return {
    mode: "live",
    workspaces: () => call("GET", "/api/workspaces"),
    snapshot: (ws) => call("GET", `/api/workspaces/${e(ws)}`),
    audit: (ws, q = {}) => call("GET", `/api/audit?${new URLSearchParams({ workspace_id: ws, ...(q.before ? { before: String(q.before) } : {}), ...(q.action ? { action: q.action } : {}), ...(q.actor ? { actor: q.actor } : {}) })}`),
    createWorkspace: async (name, slug) => (await call<{ id: string }>("POST", "/api/workspaces", { name, slug })).id,
    invite: async (ws, email, role) => (await call<{ code: string }>("POST", `/api/workspaces/${e(ws)}/invites`, { email, role })).code,
    acceptInvite: async (code) => (await call<{ id: string }>("POST", "/api/invites/accept", { code })).id,
    setMemberRole: (ws, u, role) => done(call("PUT", `/api/workspaces/${e(ws)}/members/${e(u)}`, { role })),
    renameWorkspace: (ws, name) => done(call("PATCH", `/api/workspaces/${e(ws)}`, { name })),
    updateAgent: (ws, a, change) => done(call("PATCH", `/api/workspaces/${e(ws)}/agents/${e(a)}`, change)),
    createAgent: (a) => done(call("POST", "/api/agents", a)),
    setAgentStatus: (ws, a, status) => done(call("POST", `/api/workspaces/${e(ws)}/agents/${e(a)}/status`, { status })),
    setPolicy: (ws, a, p) => done(call("PUT", `/api/workspaces/${e(ws)}/agents/${e(a)}/policy`, p)),
    tokens: (ws) => call("GET", `/api/agent-tokens?workspace_id=${e(ws)}`),
    issueToken: async (t) => (await call<{ token: string }>("POST", "/api/agent-tokens", t)).token,
    revokeToken: (ws, id) => done(call("DELETE", `/api/workspaces/${e(ws)}/agent-tokens/${e(id)}`)),
    dismissOpportunity: (ws, id) => done(call("POST", `/api/workspaces/${e(ws)}/opportunities/${e(id)}/dismiss`)),
    simulate: async (r) => (await call<{ simulation: Awaited<ReturnType<DataSource["simulate"]>> }>("POST", "/api/simulations", r)).simulation,
    requestApproval: (ws, simulation) => done(call("POST", "/api/approvals", { workspace_id: ws, simulation_id: simulation })),
    decide: (ws, id, decision, hash) => done(call("POST", `/api/approvals/${e(id)}/decision`, { workspace_id: ws, decision, intent_hash: hash })),
  };
}
