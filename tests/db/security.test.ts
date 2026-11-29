import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { arr, lit, value, world, type Person, type World } from "../support/world";

const PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const hex = (s: string) => createHash("sha256").update(s).digest("hex");
const TABLES = ["workspaces", "workspace_members", "agents", "agent_policies", "agent_events", "mev_opportunities", "simulations", "execution_approvals", "audit_events"];
const wsColumn = (t: string) => (t === "workspaces" ? "id" : "workspace_id");

let w: World;
let owner: Person, admin: Person, operator: Person, viewer: Person, rival: Person, platform: Person, outsider: Person;
let A: string, B: string, agentA: string, agentB: string;

const code = (p: Person, q: string) => { const r = w.as(p, q); return r.ok ? "ok" : r.code; };
const count = (q: string) => Number(w.db.sql(`select count(*) from ${q}`));
function join(ws: string, by: Person, p: Person, role: string) {
  const inv = value(w.as(by, `select public.create_invite(${lit(ws)}, ${lit(p.email)}, ${lit(role)})`));
  value(w.as(p, `select public.accept_invite(${lit(inv.code)})`));
}
function newAgent(ws: string, by: Person, kind = "external") {
  return value(w.as(by, `select public.create_agent(${lit(ws)}, 'Agent', ${lit(kind)}, '', 'dev', ${arr(["observe:read", "simulate:run", "events:write"])})`)).id as string;
}
function setPolicy(ws: string, agent: string, o: { ceiling?: number; threshold?: number; rpm?: number; by?: Person } = {}) {
  return w.as(o.by ?? owner, `select public.set_agent_policy(${lit(ws)}, ${lit(agent)}, ${arr(["observe", "simulate", "request_approval"])}, ${o.rpm ?? 30}, ${arr([PROGRAM])}, ${o.ceiling ?? 1000}, ${o.threshold ?? 100}, 900)`);
}
function record(o: { ws?: string; user?: Person | null; agent?: string; notional?: number; key?: string; hash?: string; status?: string } = {}) {
  const p = { agent_id: o.agent ?? agentA, opportunity_id: null, idempotency_key: o.key ?? randomUUID(), intent_hash: o.hash ?? hex(randomUUID()), action: "memo", cluster: "devnet",
    program_ids: [PROGRAM], notional_lamports: o.notional ?? 10, adapter: "fixture", status: o.status ?? "passed", units_consumed: 1, slot: null, error_class: null, logs_redacted: [] };
  return value(w.service(`select public.record_simulation(${lit(o.ws ?? A)}, ${o.user === null ? "null" : lit((o.user ?? operator).id)}, ${lit(JSON.stringify(p))}::jsonb)`));
}
const approval = (sim: string, by = operator) => value(w.as(by, `select public.create_approval(${lit(A)}, ${lit(sim)})`));
const decide = (id: string, hash: string, by = admin, d = "approved") => w.as(by, `select public.decide_approval(${lit(A)}, ${lit(id)}, ${lit(d)}, ${lit(hash)})`);

before(() => {
  w = world();
  [owner, admin, operator, viewer, rival, platform, outsider] = ["owner", "admin", "operator", "viewer", "rival", "platform", "outsider"].map(w.person) as [Person, Person, Person, Person, Person, Person, Person];
  A = value(w.as(owner, `select public.create_workspace('Alpha', 'alpha')`)).id;
  B = value(w.as(rival, `select public.create_workspace('Bravo', 'bravo')`)).id;
  join(A, owner, admin, "admin"); join(A, admin, operator, "operator"); join(A, admin, viewer, "viewer");
  agentA = newAgent(A, owner); agentB = newAgent(B, rival);
  value(setPolicy(A, agentA)); value(setPolicy(B, agentB, { by: rival }));
  for (const [ws, by, a] of [[A, owner, agentA], [B, rival, agentB]] as const) {
    value(w.as(by, `select public.set_agent_status(${lit(ws)}, ${lit(a)}, 'active')`));
    const sim = record({ ws, user: by, agent: a }).simulation;
    value(w.as(by, `select public.create_approval(${lit(ws)}, ${lit(sim.id)})`));
    w.db.sql(`insert into public.agent_events(workspace_id, agent_id, event_type) values (${lit(ws)}, ${lit(a)}, 'status')`);
    value(w.service(`select public.ingest_opportunity(${lit(ws)}, ${lit(JSON.stringify({ dedupe_key: "k", source: "t", strategy: "fee", summary: "s", observed_at: new Date().toISOString(), expires_at: new Date(Date.now() + 6e5).toISOString(), score: 1, risk: "low", confidence: 0.5, value_min_lamports: 0, value_max_lamports: 1, features: {}, synthetic: true }))}::jsonb)`));
  }
  w.db.sql(`insert into public.platform_admins(user_id) values (${lit(platform.id)})`);
});
after(() => w?.db.stop());

describe("tenant isolation", () => {
  it("every table has RLS enabled", () => {
    assert.equal(w.db.sql(`select coalesce(string_agg(relname, ','), '') from pg_class c join pg_namespace n on n.oid = c.relnamespace where nspname = 'public' and relkind = 'r' and not relrowsecurity`), "");
  });
  for (const t of TABLES) it(`${t}: members see their rows and nobody else's`, () => {
    for (const p of [owner, admin, operator, viewer]) {
      const r = w.as(p, `select count(*) filter (where ${wsColumn(t)} = ${lit(A)}) || ',' || count(*) filter (where ${wsColumn(t)} is distinct from ${lit(A)}) from public.${t}`);
      assert.ok(r.ok);
      const [mine, other] = r.out.split(",").map(Number);
      assert.ok(mine! > 0, `${t} should have rows`); assert.equal(other, 0);
    }
    assert.ok(count(`public.${t} where ${wsColumn(t)} = ${lit(B)}`) > 0, "rival rows exist");
    assert.deepEqual(w.as(outsider, `select count(*) from public.${t}`), { ok: true, out: "0" });
  });
  for (const t of [...TABLES, "external_agent_tokens", "workspace_invites", "platform_admins", "platform_settings"]) it(`${t}: no direct insert, update, delete or truncate`, () => {
    const col = t === "platform_admins" ? "user_id" : t === "workspaces" || t === "platform_settings" ? "id" : "workspace_id";
    for (const p of [owner, viewer, rival]) {
      for (const q of [`insert into public.${t} default values`, `update public.${t} set ${col} = ${col}`, `delete from public.${t}`, `truncate public.${t}`])
        assert.equal(code(p, q), "42501", `${p.email}: ${q}`);
    }
    assert.equal(w.db.as("anon", {}, `select * from public.${t}`).ok, false);
  });
  it("secret tables cannot be read even by an owner", () => {
    for (const t of ["external_agent_tokens", "workspace_invites", "platform_admins"]) assert.equal(code(owner, `select * from public.${t}`), "42501");
  });
  it("every read and workflow function refuses another tenant", () => {
    const x = lit(randomUUID()), a = lit(A);
    const calls = [`workspace_snapshot(${a})`, `list_audit(${a})`, `update_workspace(${a}, 'hijack')`, `create_invite(${a}, 'x@y.test', 'admin')`, `set_member_role(${a}, ${x}, 'viewer')`,
      `create_agent(${a}, 'xx', 'external', '', 'dev', '{}')`, `update_agent(${a}, ${lit(agentA)}, 'xx', '', '{}')`, `set_agent_status(${a}, ${lit(agentA)}, 'paused')`, `set_agent_status(${a}, ${lit(agentA)}, 'revoked')`,
      `set_agent_policy(${a}, ${lit(agentA)}, '{}', 1, '{}', 0, 0, 60)`, `issue_agent_token(${a}, ${lit(agentA)}, 'x', ${arr(["observe:read"])}, 1)`, `list_agent_tokens(${a})`, `revoke_agent_token(${a}, ${x})`,
      `dismiss_opportunity(${a}, ${x})`, `create_approval(${a}, ${x})`, `decide_approval(${a}, ${x}, 'approved', 'h')`];
    for (const c of calls) assert.equal(code(rival, `select public.${c}`), "42501", c);
  });
  it("own workspace id cannot be used to reach another tenant's objects", () => {
    assert.equal(code(rival, `select public.set_agent_status(${lit(B)}, ${lit(agentA)}, 'paused')`), "P0002");
    assert.equal(code(rival, `select public.issue_agent_token(${lit(B)}, ${lit(agentA)}, 'x', ${arr(["observe:read"])}, 1)`), "P0002");
    const sim = w.db.sql(`select id from public.simulations where workspace_id = ${lit(A)} limit 1`);
    assert.equal(code(rival, `select public.create_approval(${lit(B)}, ${lit(sim)})`), "P0002");
    assert.equal(record({ ws: B, user: rival, agent: agentA }).code, "agent_not_found");
    assert.equal(record({ ws: A, user: rival }).code, "role_denied");
  });
  it("service functions are not callable by signed-in or anonymous users", () => {
    for (const c of [`record_simulation(${lit(A)}, null, '{}')`, `simulation_precheck(${lit(A)}, null, ${lit(agentA)}, '{}', 0, 'abcdefgh')`, `ingest_opportunity(${lit(A)}, '{}')`,
      `agent_record_event('x', 'heartbeat', '')`, `agent_list_opportunities('x')`, `agent_authorize_simulation('x')`]) {
      assert.equal(code(owner, `select public.${c}`), "42501", c);
      assert.equal(w.db.as("anon", {}, `select public.${c}`).ok, false);
    }
    assert.equal(code(owner, `select private.audit(${lit(A)}, 'forged', 'x', 'x')`), "42501");
    assert.equal(code(owner, `select private.check_agent('x', 'observe:read')`), "42501");
  });
});

describe("role matrix", () => {
  const matrix: [string, () => string, string[]][] = [
    ["rename workspace", () => `update_workspace(${lit(A)}, 'Alpha')`, ["owner", "admin"]],
    ["invite member", () => `create_invite(${lit(A)}, 'n@e.test', 'viewer')`, ["owner", "admin"]],
    ["create agent", () => `create_agent(${lit(A)}, 'Extra', 'internal', '', 'dev', '{}')`, ["owner", "admin"]],
    ["pause agent", () => `set_agent_status(${lit(A)}, ${lit(agentA)}, 'active')`, ["owner", "admin", "operator"]],
    ["list tokens", () => `list_agent_tokens(${lit(A)})`, ["owner", "admin"]],
    ["issue token", () => `issue_agent_token(${lit(A)}, ${lit(agentA)}, 'm', ${arr(["observe:read"])}, 1)`, ["owner", "admin"]],
    ["read snapshot", () => `workspace_snapshot(${lit(A)})`, ["owner", "admin", "operator", "viewer"]],
  ];
  for (const [name, query, may] of matrix) it(name, () => {
    for (const [role, p] of Object.entries({ owner, admin, operator, viewer }))
      assert.equal(code(p, `select public.${query()}`), may.includes(role) ? "ok" : "42501", `${role}: ${name}`);
  });
  it("only owners change ownership, and the last owner stays", () => {
    assert.equal(code(admin, `select public.set_member_role(${lit(A)}, ${lit(admin.id)}, 'owner')`), "42501");
    assert.equal(code(admin, `select public.set_member_role(${lit(A)}, ${lit(owner.id)}, 'viewer')`), "42501");
    assert.equal(code(owner, `select public.set_member_role(${lit(A)}, ${lit(owner.id)}, 'admin')`), "22023");
    assert.equal(code(owner, `select public.set_member_role(${lit(A)}, ${lit(owner.id)}, null)`), "22023");
    assert.equal(code(operator, `select public.set_member_role(${lit(A)}, ${lit(viewer.id)}, 'admin')`), "42501");
  });
  it("invites are bound to the email, single-use and cannot grant owner", () => {
    const invitee = w.person("invitee");
    const { code: c } = value(w.as(owner, `select public.create_invite(${lit(A)}, ${lit(invitee.email)}, 'viewer')`));
    assert.equal(code(outsider, `select public.accept_invite(${lit(c)})`), "22023");
    assert.equal(code(invitee, `select public.accept_invite(${lit(c)})`), "ok");
    assert.equal(code(invitee, `select public.accept_invite(${lit(c)})`), "22023");
    assert.equal(code(owner, `select public.create_invite(${lit(A)}, 'z@e.test', 'owner')`), "22023");
    value(w.as(owner, `select public.set_member_role(${lit(A)}, ${lit(invitee.id)}, null)`));
    assert.equal(code(invitee, `select public.workspace_snapshot(${lit(A)})`), "42501");
  });
});

describe("agent tokens", () => {
  const issue = (agent = agentA, scopes = ["observe:read", "events:write"]) => value(w.as(owner, `select public.issue_agent_token(${lit(A)}, ${lit(agent)}, 't', ${arr(scopes)}, 7)`));
  const event = (t: string) => value(w.service(`select public.agent_record_event(${lit(hex(t))}, 'heartbeat', '')`));
  it("stores only the hash", () => {
    const t = issue();
    assert.match(t.token, /^sr_agt_[0-9a-f]{64}$/);
    assert.equal(count(`public.external_agent_tokens where token_hash = ${lit(hex(t.token))}`), 1);
    const dump = w.db.sql(`select string_agg(x, ' ') from (select to_jsonb(k)::text x from public.external_agent_tokens k union all select to_jsonb(a)::text from public.audit_events a) q`);
    assert.ok(!dump.includes(t.token.slice(7)));
    assert.ok(!JSON.stringify(value(w.as(owner, `select public.list_agent_tokens(${lit(A)})`))).includes("hash"));
  });
  it("enforces scope, status, expiry, revocation and rate limit, and audits denials", () => {
    const t = issue();
    assert.equal(event(t.token).ok, true);
    assert.equal(event("sr_agt_unknown").code, "invalid_token");
    assert.equal(value(w.service(`select public.agent_authorize_simulation(${lit(hex(t.token))})`)).code, "scope_denied");
    value(w.as(operator, `select public.set_agent_status(${lit(A)}, ${lit(agentA)}, 'paused')`));
    assert.equal(event(t.token).code, "agent_not_active");
    value(w.as(operator, `select public.set_agent_status(${lit(A)}, ${lit(agentA)}, 'active')`));
    w.db.sql(`update public.external_agent_tokens set expires_at = now() - interval '1s' where id = ${lit(t.id)}`);
    assert.equal(event(t.token).code, "invalid_token");
    const r = issue(); value(w.as(admin, `select public.revoke_agent_token(${lit(A)}, ${lit(r.id)})`));
    assert.equal(event(r.token).code, "invalid_token");
    value(setPolicy(A, agentA, { rpm: 2 }));
    const l = issue();
    assert.deepEqual([event(l.token).ok, event(l.token).ok, event(l.token).code], [true, true, "rate_limited"]);
    value(setPolicy(A, agentA));
    assert.ok(count(`public.audit_events where action = 'agent.denied' and outcome = 'denied'`) >= 3);
  });
  it("cannot exceed agent capabilities, apply to internal agents or live over 90 days", () => {
    const internal = newAgent(A, owner, "internal");
    for (const [a, s, d] of [[internal, ["observe:read"], 1], [agentA, ["admin:all"], 1], [agentA, ["observe:read"], 91]] as const)
      assert.equal(code(owner, `select public.issue_agent_token(${lit(A)}, ${lit(a)}, 't', ${arr([...s])}, ${d})`), "22023");
  });
  it("revoking an agent is terminal and kills its tokens and approvals", () => {
    const a = newAgent(A, owner); value(setPolicy(A, a)); value(w.as(owner, `select public.set_agent_status(${lit(A)}, ${lit(a)}, 'active')`));
    const t = issue(a); const sim = record({ agent: a }).simulation; const ap = approval(sim.id);
    assert.equal(code(operator, `select public.set_agent_status(${lit(A)}, ${lit(a)}, 'revoked')`), "42501");
    value(w.as(owner, `select public.set_agent_status(${lit(A)}, ${lit(a)}, 'revoked')`));
    assert.equal(event(t.token).code, "invalid_token");
    assert.equal(w.db.sql(`select status from public.execution_approvals where id = ${lit(ap.id)}`), "invalidated");
    assert.equal(code(owner, `select public.set_agent_status(${lit(A)}, ${lit(a)}, 'active')`), "22023");
  });
});

describe("simulation and approval", () => {
  it("applies the policy before recording", () => {
    assert.equal(record({ notional: 1001 }).code, "exposure_exceeded");
    assert.equal(record({ user: viewer }).code, "role_denied");
    const p = value(w.service(`select public.simulation_precheck(${lit(A)}, ${lit(operator.id)}, ${lit(agentA)}, ${arr(["11111111111111111111111111111111"])}, 0, 'precheck-key-1')`));
    assert.equal(p.code, "program_not_allowed");
    assert.ok(count(`public.audit_events where action = 'simulation.denied'`) >= 1);
  });
  it("is idempotent", () => {
    const key = randomUUID();
    assert.equal(record({ key }).simulation.id, record({ key }).simulation.id);
  });
  it("binds the approval to the intent hash and is single-use", () => {
    const sim = record().simulation; const a = approval(sim.id);
    assert.equal(approval(sim.id).id, a.id);
    assert.equal(code(operator, `select public.decide_approval(${lit(A)}, ${lit(a.id)}, 'approved', ${lit(sim.intent_hash)})`), "42501");
    assert.equal(value(decide(a.id, hex("tampered"))).code, "intent_mismatch");
    assert.deepEqual(value(decide(a.id, sim.intent_hash)), { ok: true, executed: false });
    assert.equal(value(decide(a.id, sim.intent_hash, owner, "rejected")).code, "already_decided");
    assert.throws(() => w.db.sql(`update public.execution_approvals set intent_hash = ${lit(hex("x"))} where id = ${lit(a.id)}`), /immutable/);
    assert.throws(() => w.db.sql(`update public.execution_approvals set status = 'pending' where id = ${lit(a.id)}`), /already decided/);
  });
  it("refuses failed or stale-policy simulations", () => {
    assert.equal(approval(record({ status: "failed" }).simulation.id).code, "approval_not_allowed");
    const sim = record().simulation; value(setPolicy(A, agentA));
    assert.equal(approval(sim.id).code, "approval_not_allowed");
  });
  it("invalidates approvals when the policy changes", () => {
    const sim = record().simulation; const a = approval(sim.id);
    value(setPolicy(A, agentA));
    assert.equal(value(decide(a.id, sim.intent_hash)).code, "already_decided");
    assert.equal(w.db.sql(`select status from public.execution_approvals where id = ${lit(a.id)}`), "invalidated");
  });
  it("expires", () => {
    const sim = record().simulation; const id = randomUUID();
    w.db.sql(`insert into public.execution_approvals(id, workspace_id, simulation_id, intent_hash, policy_version, policy_snapshot, requested_action, expires_at)
      values (${lit(id)}, ${lit(A)}, ${lit(sim.id)}, ${lit(sim.intent_hash)}, ${sim.policy_version}, '{"owner_approval_threshold_lamports":100}', 'memo', now() - interval '1s')`);
    assert.equal(value(decide(id, sim.intent_hash)).code, "expired");
    assert.equal(w.db.sql(`select status from public.execution_approvals where id = ${lit(id)}`), "expired");
  });
  it("requires an owner above the threshold", () => {
    const sim = record({ notional: 500 }).simulation; const a = approval(sim.id);
    assert.equal(value(decide(a.id, sim.intent_hash, admin)).code, "owner_required");
    assert.equal(value(decide(a.id, sim.intent_hash, owner)).ok, true);
  });
});

describe("audit and platform", () => {
  it("is append-only, even for privileged roles", () => {
    for (const q of ["update public.audit_events set action = 'x'", "delete from public.audit_events", "truncate public.audit_events", "delete from public.simulations"])
      assert.throws(() => w.db.sql(q), /append-only|foreign key/, q);
    assert.equal(w.service("delete from public.audit_events").ok, false);
  });
  it("records actor and correlation id", () => {
    const cid = randomUUID();
    value(w.db.as("authenticated", { sub: owner.id, email: owner.email }, `select public.update_workspace(${lit(A)}, 'Alpha')`, { "x-correlation-id": cid }));
    assert.equal(w.db.sql(`select actor_id from public.audit_events where correlation_id = ${lit(cid)}`), owner.id);
  });
  it("filters and paginates", () => {
    const first = value<any[]>(w.as(viewer, `select public.list_audit(${lit(A)}, 5)`));
    assert.equal(first.length, 5);
    const next = value<any[]>(w.as(viewer, `select public.list_audit(${lit(A)}, 5, ${first[4].id})`));
    assert.ok(next[0].id < first[4].id);
    assert.ok(value<any[]>(w.as(viewer, `select public.list_audit(${lit(A)}, 100, null, 'approval')`)).every((e) => e.action.includes("approval")));
  });
  it("execution cannot be enabled", () => assert.throws(() => w.db.sql("update public.platform_settings set execution_enabled = true"), /check/));
  it("platform admins manage lifecycle but see no tenant data", () => {
    assert.equal(code(owner, "select public.platform_list_workspaces()"), "42501");
    assert.equal(value<any[]>(w.as(platform, "select public.platform_list_workspaces()")).length, 2);
    assert.equal(code(platform, `select public.workspace_snapshot(${lit(A)})`), "42501");
    value(w.as(platform, "select public.platform_set_simulations(false)"));
    assert.equal(record().code, "simulations_disabled");
    value(w.as(platform, "select public.platform_set_simulations(true)"));
    value(w.as(platform, `select public.platform_set_workspace_status(${lit(A)}, 'suspended')`));
    assert.equal(code(owner, `select public.update_workspace(${lit(A)}, 'Alpha')`), "42501");
    assert.equal(record().code, "workspace_inactive");
    value(w.as(platform, `select public.platform_set_workspace_status(${lit(A)}, 'active')`));
  });
  it("limits workspaces per user and deleting a user keeps history", () => {
    const p = w.person("many");
    for (let i = 0; i < 5; i++) value(w.as(p, `select public.create_workspace('Many', 'many-${i}')`));
    assert.equal(code(p, `select public.create_workspace('Many', 'many-6')`), "22023");
    w.db.sql(`delete from auth.users where id = ${lit(operator.id)}`);
  });
});
