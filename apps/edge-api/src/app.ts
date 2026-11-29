import { agentTokenHash, denialStatus, RateLimiter, secretEquals } from "@stone-rail/agent-gateway";
import { fixtureSimulator, inspectUnsigned, RpcError, rpcSimulator, TransactionError, type Simulator } from "@stone-rail/chain-adapter";
import { intentHash, schemas, scoreOpportunity, type Simulation, type SimulationRequest } from "@stone-rail/shared";
import type { Env } from "./env";
import { ApiError, supabase, type Supabase } from "./supabase";

const MAX_BODY = 16 * 1024;
const UUID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";

interface Ctx { req: Request; url: URL; env: Env; db: Supabase; params: string[]; fetcher: typeof fetch }
interface UserCtx extends Ctx { jwt: string }
type Handler = (c: Ctx) => Promise<Response>;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });

interface Schema<T> { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } }
async function body<T>(req: Request, schema: Schema<T>): Promise<T> {
  if (!req.headers.get("content-type")?.startsWith("application/json")) throw new ApiError(415, "unsupported_media_type", "send application/json");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) throw new ApiError(413, "too_large", "request body too large");
  // enforce the limit while reading: content-length can be absent or false
  const chunks: Uint8Array[] = []; let size = 0;
  const reader = req.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) { await reader.cancel(); throw new ApiError(413, "too_large", "request body too large"); }
    chunks.push(value);
  }
  let raw: unknown;
  try { raw = JSON.parse(await new Blob(chunks as BlobPart[]).text()); } catch { throw new ApiError(400, "invalid_json", "body is not valid JSON"); }
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError(400, "invalid_request", r.error.issues.map((i) => `${i.path.map(String).join(".") || "body"}: ${i.message}`).join("; "));
  return r.data;
}

/** Workflow results carry ok:false for audited refusals. */
function result(r: { ok?: boolean; code?: string; message?: string }, status = 200): Response {
  if (r && r.ok === false) {
    const code = r.code ?? "refused";
    const conflict = ["approval_not_allowed", "already_decided", "expired", "intent_mismatch", "policy_changed", "agent_not_active"].includes(code);
    return json({ error: { code, message: r.message ?? code.replaceAll("_", " ") } }, conflict ? 409 : denialStatus(code));
  }
  return json(r, status);
}

const user = (h: (c: UserCtx) => Promise<Response>): Handler => async (c) => {
  const jwt = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(c.req.headers.get("authorization") ?? "")?.[1];
  if (!jwt) throw new ApiError(401, "unauthorised", "sign in required");
  return h({ ...c, jwt });
};
const agent = (h: (c: Ctx, hash: string) => Promise<Response>): Handler => async (c) => {
  const hash = await agentTokenHash(c.req.headers.get("authorization"));
  if (!hash) throw new ApiError(401, "invalid_token", "a valid agent token is required");
  return h(c, hash);
};
const q = (c: Ctx, name: string) => c.url.searchParams.get(name);
function wsQuery(c: Ctx): string {
  const v = q(c, "workspace_id");
  if (!v || !new RegExp(`^${UUID}$`).test(v)) throw new ApiError(400, "invalid_request", "workspace_id is required");
  return v;
}

function simulator(env: Env, cluster: string, fetcher: typeof fetch): Simulator {
  if (env.SIMULATION_ADAPTER !== "rpc") return fixtureSimulator;
  if (!env.SOLANA_RPC_URL) throw new ApiError(503, "rpc_not_configured", "RPC simulation is not configured");
  if (cluster !== (env.SOLANA_CLUSTER ?? "devnet")) throw new ApiError(400, "cluster_not_configured", `this environment simulates on ${env.SOLANA_CLUSTER ?? "devnet"} only`);
  return rpcSimulator({ url: env.SOLANA_RPC_URL, fetch: fetcher });
}

async function runSimulation(c: Ctx, input: SimulationRequest, userId: string | null): Promise<Response> {
  const t = inspectUnsigned(input.intent.transaction);
  // exposure is the larger of what the caller declared and what the System Program instructions move
  const declared = BigInt(input.intent.notional_lamports);
  const exposure = t.systemLamportsOut > declared ? t.systemLamportsOut : declared;
  if (exposure > BigInt(Number.MAX_SAFE_INTEGER)) throw new ApiError(400, "invalid_request", "exposure out of range");
  const sim = simulator(c.env, input.intent.cluster, c.fetcher);
  const pre = await c.db.asService<{ ok: boolean; code?: string; replay?: Simulation }>("simulation_precheck", {
    p_ws: input.workspace_id, p_user: userId, p_agent: input.agent_id, p_programs: t.programIds, p_notional: Number(exposure), p_idempotency: input.idempotency_key });
  if (!pre.ok) return result(pre);
  const hash = await intentHash(input.workspace_id, input.agent_id, input.intent);
  if (pre.replay) {
    if (pre.replay.intent_hash !== hash) throw new ApiError(409, "idempotency_conflict", "idempotency key was used for a different intent");
    return json({ ok: true, simulation: pre.replay });
  }
  const outcome = await sim.simulate(input.intent.transaction);
  const saved = await c.db.asService<{ ok: boolean; code?: string; simulation?: Simulation }>("record_simulation", {
    p_ws: input.workspace_id, p_user: userId,
    p: { ...outcome, agent_id: input.agent_id, opportunity_id: input.opportunity_id, idempotency_key: input.idempotency_key, intent_hash: hash,
      action: input.intent.action, cluster: input.intent.cluster, program_ids: t.programIds, notional_lamports: Number(exposure) } });
  if (saved.ok && saved.simulation?.intent_hash !== hash) throw new ApiError(409, "idempotency_conflict", "idempotency key was used for a different intent");
  return result(saved, 201);
}

const routes: Array<[string, string, Handler]> = [
  ["GET", "/api/health", async (c) => json({ ok: true, environment: c.env.ENVIRONMENT, execution_enabled: false })],

  ["GET", "/api/workspaces", user(async (c) => json(await c.db.asUser(c.jwt, "list_my_workspaces")))],
  ["POST", "/api/workspaces", user(async (c) => { const b = await body(c.req, schemas.createWorkspace); return result(await c.db.asUser(c.jwt, "create_workspace", { p_name: b.name, p_slug: b.slug }), 201); })],
  ["GET", `/api/workspaces/${UUID}`, user(async (c) => json(await c.db.asUser(c.jwt, "workspace_snapshot", { p_ws: c.params[0] })))],
  ["PATCH", `/api/workspaces/${UUID}`, user(async (c) => { const b = await body(c.req, schemas.updateWorkspace); return result(await c.db.asUser(c.jwt, "update_workspace", { p_ws: c.params[0], p_name: b.name })); })],
  ["POST", `/api/workspaces/${UUID}/invites`, user(async (c) => { const b = await body(c.req, schemas.createInvite); return result(await c.db.asUser(c.jwt, "create_invite", { p_ws: c.params[0], p_email: b.email, p_role: b.role }), 201); })],
  ["POST", "/api/invites/accept", user(async (c) => { const b = await body(c.req, schemas.acceptInvite); return result(await c.db.asUser(c.jwt, "accept_invite", { p_code: b.code })); })],
  ["PUT", `/api/workspaces/${UUID}/members/${UUID}`, user(async (c) => { const b = await body(c.req, schemas.setMemberRole); return result(await c.db.asUser(c.jwt, "set_member_role", { p_ws: c.params[0], p_user: c.params[1], p_role: b.role })); })],

  ["POST", "/api/agents", user(async (c) => { const b = await body(c.req, schemas.createAgent); return result(await c.db.asUser(c.jwt, "create_agent", { p_ws: b.workspace_id, p_name: b.name, p_kind: b.kind, p_purpose: b.purpose, p_environment: b.environment, p_capabilities: b.capabilities }), 201); })],
  ["PATCH", `/api/workspaces/${UUID}/agents/${UUID}`, user(async (c) => { const b = await body(c.req, schemas.updateAgent); return result(await c.db.asUser(c.jwt, "update_agent", { p_ws: c.params[0], p_agent: c.params[1], p_name: b.name, p_purpose: b.purpose, p_capabilities: b.capabilities })); })],
  ["POST", `/api/workspaces/${UUID}/agents/${UUID}/status`, user(async (c) => { const b = await body(c.req, schemas.agentStatus); return result(await c.db.asUser(c.jwt, "set_agent_status", { p_ws: c.params[0], p_agent: c.params[1], p_status: b.status })); })],
  ["PUT", `/api/workspaces/${UUID}/agents/${UUID}/policy`, user(async (c) => { const b = await body(c.req, schemas.policyInput); return result(await c.db.asUser(c.jwt, "set_agent_policy", { p_ws: c.params[0], p_agent: c.params[1], p_allowed_actions: b.allowed_actions, p_max_rpm: b.max_requests_per_minute, p_program_ids: b.allowed_program_ids, p_max_notional: b.max_notional_lamports, p_owner_threshold: b.owner_approval_threshold_lamports, p_ttl: b.approval_ttl_seconds })); })],

  ["GET", "/api/agent-tokens", user(async (c) => json(await c.db.asUser(c.jwt, "list_agent_tokens", { p_ws: wsQuery(c) })))],
  ["POST", "/api/agent-tokens", user(async (c) => { const b = await body(c.req, schemas.issueToken); return result(await c.db.asUser(c.jwt, "issue_agent_token", { p_ws: b.workspace_id, p_agent: b.agent_id, p_label: b.label, p_scopes: b.scopes, p_ttl_days: b.ttl_days }), 201); })],
  ["DELETE", `/api/workspaces/${UUID}/agent-tokens/${UUID}`, user(async (c) => result(await c.db.asUser(c.jwt, "revoke_agent_token", { p_ws: c.params[0], p_token: c.params[1] })))],

  ["POST", "/api/agent-events", agent(async (c, hash) => { const b = await body(c.req, schemas.agentEvent); return result(await c.db.asService("agent_record_event", { p_hash: hash, p_type: b.type, p_message: b.message }), 201); })],
  ["GET", "/api/agent/opportunities", agent(async (c, hash) => result(await c.db.asService("agent_list_opportunities", { p_hash: hash })))],
  ["POST", "/api/agent/simulations", agent(async (c, hash) => {
    const b = await body(c.req, schemas.agentSimulationRequest);
    const who = await c.db.asService<{ ok: boolean; code?: string; workspace_id: string; agent_id: string }>("agent_authorize_simulation", { p_hash: hash });
    if (!who.ok) return result(who);
    // workspace and agent come from the token, never from the request body
    return runSimulation(c, { ...b, workspace_id: who.workspace_id, agent_id: who.agent_id }, null);
  })],

  ["POST", "/api/opportunities/ingest", async (c) => {
    const given = c.req.headers.get("x-ingest-secret") ?? "";
    if (!c.env.INGEST_SECRET || c.env.INGEST_SECRET.length < 32 || !(await secretEquals(given, c.env.INGEST_SECRET))) throw new ApiError(401, "unauthorised", "trusted ingestion identity required");
    const { workspace_id, ttl_seconds, ...b } = await body(c.req, schemas.ingestOpportunity);
    const observed = Date.parse(b.observed_at);
    if (observed > Date.now() + 60_000) throw new ApiError(400, "invalid_request", "observed_at is in the future");
    const s = scoreOpportunity(b.features);
    return result(await c.db.asService("ingest_opportunity", { p_ws: workspace_id, p: { ...b, expires_at: new Date(observed + ttl_seconds * 1000).toISOString(), score: s.score, risk: s.risk, confidence: s.confidence } }), 201);
  }],
  ["POST", `/api/workspaces/${UUID}/opportunities/${UUID}/dismiss`, user(async (c) => result(await c.db.asUser(c.jwt, "dismiss_opportunity", { p_ws: c.params[0], p_opportunity: c.params[1] })))],

  ["POST", "/api/simulations", user(async (c) => { const me = await c.db.user(c.jwt); return runSimulation(c, await body(c.req, schemas.simulationRequest), me.id); })],
  ["POST", "/api/approvals", user(async (c) => { const b = await body(c.req, schemas.approvalRequest); return result(await c.db.asUser(c.jwt, "create_approval", { p_ws: b.workspace_id, p_simulation: b.simulation_id }), 201); })],
  ["POST", `/api/approvals/${UUID}/decision`, user(async (c) => { const b = await body(c.req, schemas.approvalDecision); return result(await c.db.asUser(c.jwt, "decide_approval", { p_ws: b.workspace_id, p_approval: c.params[0], p_decision: b.decision, p_intent_hash: b.intent_hash })); })],
  ["GET", "/api/audit", user(async (c) => {
    const limit = Number(q(c, "limit") ?? 50), before = q(c, "before"), actor = q(c, "actor");
    if (!Number.isInteger(limit) || (before && !/^\d{1,15}$/.test(before)) || (actor && !new RegExp(`^${UUID}$`).test(actor))) throw new ApiError(400, "invalid_request", "invalid pagination or filter");
    return json(await c.db.asUser(c.jwt, "list_audit", { p_ws: wsQuery(c), p_limit: limit, p_before: before ? Number(before) : null, p_action: q(c, "action")?.slice(0, 60) || null, p_actor: actor }));
  })],

  ["GET", "/api/platform/workspaces", user(async (c) => json(await c.db.asUser(c.jwt, "platform_list_workspaces")))],
  ["POST", `/api/platform/workspaces/${UUID}/status`, user(async (c) => { const b = await body(c.req, schemas.platformStatus); return result(await c.db.asUser(c.jwt, "platform_set_workspace_status", { p_ws: c.params[0], p_status: b.status })); })],
  ["POST", "/api/platform/simulations", user(async (c) => { const b = await body(c.req, schemas.platformSwitch); return result(await c.db.asUser(c.jwt, "platform_set_simulations", { p_enabled: b.enabled })); })],
];
const compiled = routes.map(([method, path, handler]) => ({ method, re: new RegExp(`^${path}$`), handler }));

export function createApp(options: { fetch?: typeof fetch; limit?: number } = {}) {
  const fetcher: typeof fetch = options.fetch ?? ((...a) => fetch(...a));
  const limiter = new RateLimiter(options.limit ?? 120);
  return async function handle(req: Request, env: Env): Promise<Response> {
    const correlationId = crypto.randomUUID();
    const url = new URL(req.url);
    const origin = req.headers.get("origin");
    const allowed = origin !== null && env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).includes(origin);
    const finish = (res: Response) => {
      const h = res.headers;
      h.set("x-correlation-id", correlationId); h.set("cache-control", "no-store"); h.set("x-content-type-options", "nosniff");
      h.set("referrer-policy", "no-referrer"); h.set("strict-transport-security", "max-age=31536000; includeSubDomains");
      h.set("content-security-policy", "default-src 'none'; frame-ancestors 'none'"); h.set("vary", "Origin");
      if (allowed) { h.set("access-control-allow-origin", origin); h.set("access-control-expose-headers", "x-correlation-id"); }
      return res;
    };
    try {
      if (origin !== null && !allowed) throw new ApiError(403, "origin_denied", "origin is not allowed");
      if (req.method === "OPTIONS") return finish(new Response(null, { status: 204, headers: { "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE", "access-control-allow-headers": "authorization,content-type", "access-control-max-age": "600" } }));
      if (!limiter.allow(req.headers.get("cf-connecting-ip") ?? "local")) throw new ApiError(429, "rate_limited", "too many requests");
      const matches = compiled.filter((r) => r.re.test(url.pathname));
      const route = matches.find((r) => r.method === req.method);
      if (!route) throw matches.length ? new ApiError(405, "method_not_allowed", "method not allowed") : new ApiError(404, "not_found", "no such route");
      const params = route.re.exec(url.pathname)!.slice(1);
      return finish(await route.handler({ req, url, env, params, fetcher, db: supabase(env, fetcher, correlationId) }));
    } catch (e) {
      const err = e instanceof ApiError ? e
        : e instanceof TransactionError ? new ApiError(400, "invalid_transaction", e.message)
        : e instanceof RpcError ? new ApiError(502, `rpc_${e.kind}`, e.message) : null;
      if (!err) console.error(JSON.stringify({ level: "error", correlationId, path: url.pathname, error: (e as Error).name }));
      const res = json({ error: { code: err?.code ?? "internal_error", message: err?.message ?? "unexpected error", correlation_id: correlationId } }, err?.status ?? 500);
      if (err?.status === 429) res.headers.set("retry-after", "60");
      return finish(res);
    }
  };
}
