/** Worker -> (fake PostgREST) -> real migrated Postgres. */
import { buildSampleTransaction, MEMO_PROGRAM, SYSTEM_PROGRAM } from "@stone-rail/chain-adapter";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createApp } from "../../apps/edge-api/src/app";
import type { Env } from "../../apps/edge-api/src/env";
import { apiSource } from "../../apps/web/src/data/api";
import { ANON, fakeSupabase, SERVICE, SUPABASE } from "../support/fake-supabase";

const INGEST = "i".repeat(40);
const env: Env = { ENVIRONMENT: "dev", ALLOWED_ORIGINS: "http://app.test", SUPABASE_URL: SUPABASE, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE, INGEST_SECRET: INGEST };
let sb: ReturnType<typeof fakeSupabase>, app: ReturnType<typeof createApp>, owner: string, viewer: string, rival: string;

async function call(method: string, path: string, o: { token?: string; body?: unknown; headers?: Record<string, string>; env?: Env; raw?: string } = {}) {
  const res = await app(new Request(`http://api.test${path}`, { method, body: o.raw ?? (o.body === undefined ? null : JSON.stringify(o.body)),
    headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.body !== undefined || o.raw ? { "content-type": "application/json" } : {}), ...o.headers } }), o.env ?? env);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}
before(() => {
  sb = fakeSupabase(); app = createApp({ fetch: sb.fetch, limit: 10_000 });
  [owner, viewer, rival] = ["owner", "viewer", "rival"].map((n) => sb.session(sb.register(`${n}@e.test`, "pw")).access_token) as [string, string, string];
});
after(() => sb?.db.stop());

describe("HTTP basics", () => {
  it("reports health with security headers", async () => {
    const r = await call("GET", "/api/health");
    assert.deepEqual(r.body, { ok: true, environment: "dev", execution_enabled: false });
    assert.equal(r.headers.get("cache-control"), "no-store"); assert.ok(r.headers.get("x-correlation-id"));
  });
  it("applies the CORS allowlist", async () => {
    assert.equal((await call("OPTIONS", "/api/workspaces", { headers: { origin: "http://app.test" } })).headers.get("access-control-allow-origin"), "http://app.test");
    const bad = await call("GET", "/api/health", { headers: { origin: "http://evil.test" } });
    assert.equal(bad.status, 403); assert.equal(bad.headers.get("access-control-allow-origin"), null);
  });
  it("rejects bad requests", async () => {
    assert.equal((await call("GET", "/api/nope")).status, 404);
    assert.equal((await call("PUT", "/api/health")).status, 405);
    assert.equal((await call("GET", "/api/workspaces")).status, 401);
    assert.equal((await call("GET", "/api/workspaces", { token: "a.b.c" })).status, 401);
    assert.equal((await call("POST", "/api/workspaces", { token: owner, raw: "{" })).status, 400);
    assert.equal((await call("POST", "/api/workspaces", { token: owner, raw: `{"name":"${"x".repeat(20000)}"}` })).status, 413);
    assert.equal((await call("POST", "/api/workspaces", { token: owner, body: { name: "n" } })).status, 400);
    assert.equal((await call("GET", "/api/audit?workspace_id=1", { token: owner })).status, 400);
  });
  it("rate limits", async () => {
    const limited = createApp({ fetch: sb.fetch, limit: 1 });
    await limited(new Request("http://api.test/api/health"), env);
    const r = await limited(new Request("http://api.test/api/health"), env);
    assert.equal(r.status, 429); assert.equal(r.headers.get("retry-after"), "60");
  });
});

describe("full journey through the web client", () => {
  it("onboards, registers an agent, simulates, approves and audits", async () => {
    const source = (token: string) => apiSource("http://api.test", { token: async () => token }, async (u, i) => app(new Request(u, i), env));
    const me = source(owner), them = source(rival), look = source(viewer);
    const ws = await me.createWorkspace("Journey", "journey");
    await look.acceptInvite(await me.invite(ws, "viewer@e.test", "viewer"));
    await me.createAgent({ workspace_id: ws, name: "Bot", kind: "external", purpose: "p", environment: "dev", capabilities: ["observe:read", "simulate:run", "events:write"] });
    const agent = (await me.snapshot(ws)).agents[0]!;
    await me.setPolicy(ws, agent.id, { allowed_actions: ["observe", "simulate", "request_approval"], max_requests_per_minute: 60, allowed_program_ids: [MEMO_PROGRAM, SYSTEM_PROGRAM], max_notional_lamports: 10_000, owner_approval_threshold_lamports: 100_000, approval_ttl_seconds: 600 });
    await me.setAgentStatus(ws, agent.id, "active");
    const token = await me.issueToken({ workspace_id: ws, agent_id: agent.id, label: "ci", scopes: ["observe:read", "simulate:run", "events:write"], ttl_days: 1 });

    const ingest = { workspace_id: ws, dedupe_key: "slot-1", source: "test", strategy: "arbitrage", summary: "s", observed_at: new Date().toISOString(), ttl_seconds: 600, value_min_lamports: 0, value_max_lamports: 5, synthetic: true,
      features: { liquidity_usd: 1e6, price_move_bps: 50, compute_units_estimate: 1000, program_count: 1, age_seconds: 1 } };
    assert.equal((await call("POST", "/api/opportunities/ingest", { body: ingest })).status, 401);
    assert.equal((await call("POST", "/api/opportunities/ingest", { body: ingest, env: { ...env, INGEST_SECRET: "" } })).status, 401);
    const first = await call("POST", "/api/opportunities/ingest", { body: ingest, headers: { "x-ingest-secret": INGEST } });
    const again = await call("POST", "/api/opportunities/ingest", { body: ingest, headers: { "x-ingest-secret": INGEST } });
    assert.equal(first.status, 201); assert.equal(again.body.id, first.body.id);
    const opportunity = (await me.snapshot(ws)).opportunities[0]!;

    const request = { workspace_id: ws, agent_id: agent.id, opportunity_id: opportunity.id, idempotency_key: randomUUID(), intent: { action: "transfer", cluster: "devnet" as const, transaction: buildSampleTransaction({ lamports: 5000 }), notional_lamports: 0 } };
    const sim = await me.simulate(request);
    assert.equal(sim.status, "passed"); assert.equal(sim.notional_lamports, 5000, "parsed exposure overrides a lower declaration");
    assert.equal((await me.simulate(request)).id, sim.id);
    await assert.rejects(me.simulate({ ...request, intent: { ...request.intent, action: "changed" } }), /different intent/);
    await assert.rejects(me.simulate({ ...request, idempotency_key: randomUUID(), intent: { ...request.intent, transaction: buildSampleTransaction({ lamports: 20_000 }) } }), /exposure exceeded/);
    await assert.rejects(look.simulate({ ...request, idempotency_key: randomUUID() }), /role denied/);
    await assert.rejects(them.simulate({ ...request, idempotency_key: randomUUID() }), /role denied/);
    await assert.rejects(them.snapshot(ws), /permission denied/);

    await me.requestApproval(ws, sim.id);
    const approval = (await me.snapshot(ws)).approvals[0]!;
    await assert.rejects(look.decide(ws, approval.id, "approved", approval.intent_hash), /permission denied/);
    await assert.rejects(me.decide(ws, approval.id, "approved", "0".repeat(64)), /intent mismatch/);
    await me.decide(ws, approval.id, "approved", approval.intent_hash);
    await assert.rejects(me.decide(ws, approval.id, "rejected", approval.intent_hash), /already been resolved/);

    // external agent API
    const auth = { token };
    assert.equal((await call("POST", "/api/agent-events", { ...auth, body: { type: "heartbeat" } })).status, 201);
    assert.equal((await call("GET", "/api/agent/opportunities", auth)).body.opportunities.length, 1);
    const own = await call("POST", "/api/agent/simulations", { ...auth, body: { idempotency_key: randomUUID(), intent: request.intent } });
    assert.equal(own.status, 201, JSON.stringify(own.body));
    assert.equal((await call("POST", "/api/agent/simulations", { ...auth, body: { workspace_id: ws, idempotency_key: randomUUID(), intent: request.intent } })).status, 400);
    assert.equal((await call("GET", "/api/workspaces", auth)).status, 401, "agent tokens are not user sessions");
    const info = (await me.tokens(ws))[0]!;
    await me.revokeToken(ws, info.id);
    assert.equal((await call("POST", "/api/agent-events", { ...auth, body: { type: "heartbeat" } })).status, 401);

    const audit = await look.audit(ws);
    for (const a of ["workspace.created", "member.invited", "member.joined", "agent.created", "policy.updated", "token.issued", "opportunity.ingested", "simulation.recorded", "simulation.denied", "approval.requested", "approval.approved", "token.revoked", "agent.denied"])
      assert.ok(audit.some((e) => e.action === a), `missing audit ${a}`);
    assert.ok(audit.every((e) => e.correlation_id));
    const snap = await me.snapshot(ws);
    assert.equal(snap.execution_enabled, false); assert.ok(!JSON.stringify(snap).includes(token));
    await me.dismissOpportunity(ws, opportunity.id);
  });
  it("has no execution route and signed transactions are refused", async () => {
    for (const p of ["/api/execute", "/api/transactions/send"]) assert.equal((await call("POST", p, { token: owner, body: {} })).status, 404);
    const raw = Buffer.from(buildSampleTransaction(), "base64"); raw[3] = 1;
    const r = await call("POST", "/api/simulations", { token: owner, body: { workspace_id: randomUUID(), agent_id: randomUUID(), idempotency_key: randomUUID(), intent: { action: "a", cluster: "devnet", transaction: raw.toString("base64"), notional_lamports: 0 } } });
    assert.equal(r.body.error.code, "invalid_transaction");
  });
});
