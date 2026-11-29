/** In-memory showcase. No network, no signing, no broadcasting: there is no code path that could. */
import { buildSampleTransaction, fixtureSimulator, inspectUnsigned, MEMO_PROGRAM, SYSTEM_PROGRAM } from "@stone-rail/chain-adapter";
import { can, intentHash, schemas, scoreOpportunity, sha256Hex, SYNTHETIC_SIGNALS, type Agent, type AuditEvent, type Permission, type Policy, type Role, type Snapshot, type TokenInfo } from "@stone-rail/shared";
import type { DataSource } from "./source";

type Tenant = Omit<Snapshot, "execution_enabled"> & { tokens: (TokenInfo & { token_hash: string })[]; audit: AuditEvent[] };
export interface DemoSource extends DataSource { role(): Role; setRole(r: Role): void }

export function demoSource(now: () => number = Date.now): DemoSource {
  let role: Role = "owner";
  let auditId = 0;
  const iso = (offset = 0) => new Date(now() + offset).toISOString();
  const uid = () => crypto.randomUUID();
  const tenants = new Map<string, Tenant>();

  const policy = (agent_id: string, version = 1): Policy => ({ agent_id, version, allowed_actions: ["observe", "simulate", "request_approval"], max_requests_per_minute: 30,
    allowed_program_ids: [MEMO_PROGRAM, SYSTEM_PROGRAM], max_notional_lamports: 2_000_000_000, owner_approval_threshold_lamports: 500_000_000, approval_ttl_seconds: 900, human_approval_required: true, enabled: true, created_at: iso() });

  function log(t: Tenant, action: string, object_type: string, object_id: string | null, outcome: AuditEvent["outcome"] = "success", metadata: Record<string, unknown> = {}) {
    t.audit.unshift({ id: ++auditId, actor_id: "demo-user", actor_type: "user", action, object_type, object_id, outcome, correlation_id: uid(), metadata_redacted: metadata, created_at: iso() });
  }
  function seed(name: string, slug: string, agentSpecs: [string, Agent["kind"], string, Agent["status"]][], signals: number[]) {
    const id = uid();
    const t: Tenant = { workspace: { id, name, slug, status: "active", role: "owner" }, members: [
      { user_id: "demo-user", email: "you@demo.invalid", role: "owner" }, { user_id: uid(), email: `operator@${slug}.invalid`, role: "operator" }, { user_id: uid(), email: `viewer@${slug}.invalid`, role: "viewer" }],
      agents: [], policies: [], agent_events: [], opportunities: [], simulations: [], approvals: [], tokens: [], audit: [] };
    for (const [n, kind, purpose, status] of agentSpecs) {
      const a: Agent = { id: uid(), name: n, kind, purpose, status, environment: "demo", capabilities: ["observe:read", "simulate:run", "events:write"], last_seen_at: status === "active" ? iso(-45_000) : null, created_at: iso() };
      t.agents.push(a); t.policies.push(policy(a.id));
    }
    for (const i of signals) {
      const s = SYNTHETIC_SIGNALS[i]!; const sc = scoreOpportunity(s.features);
      t.opportunities.push({ id: uid(), source: "synthetic-feed", strategy: s.strategy, summary: s.summary, status: "open", observed_at: iso(-s.features.age_seconds * 1000), expires_at: iso(30 * 60_000),
        score: sc.score, risk: sc.risk, confidence: sc.confidence, value_min_lamports: s.value[0], value_max_lamports: s.value[1], features: s.features, synthetic: true, created_at: iso() });
    }
    log(t, "workspace.created", "workspace", id);
    tenants.set(id, t);
    return id;
  }
  seed("Northstar Labs", "northstar", [["Sentinel", "internal", "Chain observer", "active"], ["Route Scout", "internal", "MEV signal analyst", "active"], ["Quanta", "external", "Customer research agent", "paused"], ["Risk Lens", "external", "Risk scoring client", "paused"]], [0, 1, 2]);
  seed("Orbit Capital", "orbit", [["Watchtower", "internal", "Market observer", "active"], ["Flow Mapper", "internal", "Route analytics", "paused"], ["Orbit Bot", "external", "Customer agent", "active"]], [3, 1]);
  seed("Vertex Protocol", "vertex", [["Chain Sentinel", "internal", "Account observer", "active"], ["Policy Guard", "internal", "Policy evaluation", "active"], ["Vertex Worker", "external", "Customer agent", "paused"]], [3]);

  const tenant = (ws: string) => { const t = tenants.get(ws); if (!t) throw new Error("permission denied"); return t; };
  function allow(ws: string, p: Permission): Tenant { const t = tenant(ws); if (!can(role, p)) throw new Error(`permission denied: ${role} cannot do this`); return t; }
  const agentOf = (t: Tenant, id: string) => { const a = t.agents.find((x) => x.id === id); if (!a) throw new Error("agent not found"); return a; };
  const policyOf = (t: Tenant, id: string) => t.policies.find((p) => p.agent_id === id)!;
  function invalidate(t: Tenant, agent: string, reason: string) {
    for (const a of t.approvals) if ((a.status === "pending" || a.status === "approved") && t.simulations.find((s) => s.id === a.simulation_id)?.agent_id === agent) {
      a.status = "invalidated"; log(t, "approval.invalidated", "approval", a.id, "success", { reason });
    }
  }
  const effective = (t: Tenant) => { for (const a of t.approvals) if ((a.status === "pending" || a.status === "approved") && Date.parse(a.expires_at) <= now()) a.status = "expired";
    for (const o of t.opportunities) if (o.status === "open" && Date.parse(o.expires_at) <= now()) o.status = "expired"; };

  return {
    mode: "demo",
    role: () => role,
    setRole: (r) => { role = r; },
    async workspaces() { return [...tenants.values()].map((t) => ({ ...t.workspace, role })); },
    async snapshot(ws) {
      const t = tenant(ws); effective(t);
      const { tokens: _t, audit: _a, ...rest } = t;
      return structuredClone({ ...rest, workspace: { ...rest.workspace, role }, execution_enabled: false });
    },
    async audit(ws, q = {}) { return structuredClone(tenant(ws).audit.filter((e) => (!q.before || e.id < q.before) && (!q.action || e.action.includes(q.action)) && (!q.actor || e.actor_id === q.actor)).slice(0, 50)); },
    async createWorkspace(name, slug) {
      const v = schemas.createWorkspace.parse({ name, slug });
      if ([...tenants.values()].some((t) => t.workspace.slug === v.slug)) throw new Error("that slug is already taken");
      return seed(v.name, v.slug, [], []);
    },
    async invite(ws, email, r) {
      const t = allow(ws, "member.manage"); schemas.createInvite.parse({ email, role: r });
      log(t, "member.invited", "invite", uid(), "success", { role: r });
      return "demo-invite-no-account-is-created";
    },
    async acceptInvite() { throw new Error("Invites can only be accepted in a connected environment"); },
    async setMemberRole(ws, user, r) {
      const t = allow(ws, "member.manage");
      const m = t.members.find((x) => x.user_id === user); if (!m) throw new Error("member not found");
      if ((m.role === "owner" || r === "owner") && role !== "owner") throw new Error("only an owner can change ownership");
      if (m.role === "owner" && r !== "owner" && t.members.filter((x) => x.role === "owner").length === 1) throw new Error("a workspace must keep one owner");
      if (r) { m.role = r; log(t, "member.role_changed", "member", user, "success", { to: r }); }
      else { t.members = t.members.filter((x) => x !== m); log(t, "member.removed", "member", user); }
    },
    async renameWorkspace(ws, name) {
      const t = allow(ws, "member.manage"); t.workspace.name = schemas.updateWorkspace.parse({ name }).name;
      log(t, "workspace.updated", "workspace", ws);
    },
    async updateAgent(ws, id, change) {
      const t = allow(ws, "agent.manage"); const a = agentOf(t, id); if (a.status === "revoked") throw new Error("agent not found or revoked");
      Object.assign(a, schemas.updateAgent.parse(change)); log(t, "agent.updated", "agent", id, "success", { capabilities: a.capabilities });
    },
    async createAgent(input) {
      const t = allow(input.workspace_id, "agent.manage"); const { workspace_id: _w, ...v } = schemas.createAgent.parse(input);
      const a: Agent = { ...v, id: uid(), status: "draft", last_seen_at: null, created_at: iso() };
      t.agents.push(a); t.policies.push({ ...policy(a.id), allowed_actions: ["observe", "simulate"], allowed_program_ids: [], max_notional_lamports: 0, owner_approval_threshold_lamports: 0 });
      log(t, "agent.created", "agent", a.id, "success", { kind: a.kind });
    },
    async setAgentStatus(ws, id, status) {
      const t = allow(ws, status === "revoked" ? "agent.manage" : "agent.toggle"); const a = agentOf(t, id);
      if (a.status === "revoked") throw new Error("agent is revoked");
      a.status = status;
      if (status === "revoked") { for (const k of t.tokens) if (k.agent_id === id) k.revoked_at ??= iso(); invalidate(t, id, "agent_revoked"); }
      log(t, `agent.${status}`, "agent", id);
    },
    async setPolicy(ws, id, input) {
      const t = allow(ws, "policy.manage"); if (agentOf(t, id).status === "revoked") throw new Error("agent not found or revoked");
      const v = schemas.policyInput.parse(input); const old = policyOf(t, id);
      t.policies[t.policies.indexOf(old)] = { ...old, ...v, version: old.version + 1, created_at: iso() };
      invalidate(t, id, "policy_changed"); log(t, "policy.updated", "agent", id, "success", { version: old.version + 1 });
    },
    async tokens(ws) { const t = allow(ws, "token.manage"); return t.tokens.map(({ token_hash: _h, ...k }) => ({ ...k })); },
    async issueToken(input) {
      const t = allow(input.workspace_id, "token.manage"); const v = schemas.issueToken.parse(input); const a = agentOf(t, v.agent_id);
      if (a.kind !== "external" || a.status === "revoked") throw new Error("tokens require a non-revoked external agent");
      if (!v.scopes.every((s) => a.capabilities.includes(s))) throw new Error("scopes exceed agent capabilities");
      // deliberately not shaped like a real credential
      const token = `sr_demo_${uid().replaceAll("-", "")}`;
      const id = uid();
      t.tokens.unshift({ id, agent_id: a.id, label: v.label, scopes: v.scopes, expires_at: iso(v.ttl_days * 86_400_000), last_used_at: null, revoked_at: null, token_hash: await sha256Hex(token) });
      log(t, "token.issued", "token", id, "success", { scopes: v.scopes });
      return token;
    },
    async revokeToken(ws, id) { const t = allow(ws, "token.manage"); const k = t.tokens.find((x) => x.id === id && !x.revoked_at); if (!k) throw new Error("active token not found"); k.revoked_at = iso(); log(t, "token.revoked", "token", id); },
    async dismissOpportunity(ws, id) { const t = allow(ws, "opportunity.dismiss"); const o = t.opportunities.find((x) => x.id === id && x.status === "open"); if (!o) throw new Error("open opportunity not found"); o.status = "dismissed"; log(t, "opportunity.dismissed", "opportunity", id); },
    async simulate(input) {
      const t = allow(input.workspace_id, "simulation.run"); const r = schemas.simulationRequest.parse(input);
      const hash = await intentHash(r.workspace_id, r.agent_id, r.intent);
      const prior = t.simulations.find((s) => (s as { key?: string }).key === r.idempotency_key);
      if (prior) { if (prior.intent_hash !== hash) throw new Error("idempotency key was used for a different intent"); return structuredClone(prior); }
      const a = agentOf(t, r.agent_id); const p = policyOf(t, a.id); const tx = inspectUnsigned(r.intent.transaction);
      const exposure = Math.max(Number(tx.systemLamportsOut), r.intent.notional_lamports);
      const deny = a.status !== "active" ? "agent not active" : !a.capabilities.includes("simulate:run") ? "scope denied" : !p.allowed_actions.includes("simulate") ? "policy denied"
        : !tx.programIds.every((x) => p.allowed_program_ids.includes(x)) ? "program not allowed" : exposure > p.max_notional_lamports ? "exposure exceeded" : null;
      if (deny) { log(t, "simulation.denied", "agent", a.id, "denied", { reason: deny }); throw new Error(deny); }
      const out = await fixtureSimulator.simulate(r.intent.transaction);
      const sim = { ...out, id: uid(), agent_id: a.id, opportunity_id: r.opportunity_id, policy_version: p.version, intent_hash: hash, action: r.intent.action, cluster: r.intent.cluster, program_ids: tx.programIds, notional_lamports: exposure, created_at: iso(), key: r.idempotency_key };
      t.simulations.unshift(sim); log(t, "simulation.recorded", "simulation", sim.id, sim.status === "passed" ? "success" : "failure", { intent_hash: hash });
      return structuredClone(sim);
    },
    async requestApproval(ws, simId) {
      const t = allow(ws, "approval.request"); const s = t.simulations.find((x) => x.id === simId); if (!s) throw new Error("simulation not found");
      if (t.approvals.some((a) => a.simulation_id === simId)) return;
      const p = policyOf(t, s.agent_id);
      if (s.status !== "passed" || p.version !== s.policy_version || agentOf(t, s.agent_id).status !== "active" || !p.allowed_actions.includes("request_approval") || now() - Date.parse(s.created_at) > 15 * 60_000)
        throw new Error("Needs a passed simulation under 15 minutes old, an active agent and a current policy that allows approval requests.");
      const id = uid();
      t.approvals.unshift({ id, simulation_id: s.id, intent_hash: s.intent_hash, policy_version: p.version, policy_snapshot: structuredClone(p), requested_action: s.action, status: "pending", requested_by: "demo-user", reviewer_id: null, expires_at: iso(p.approval_ttl_seconds * 1000), decided_at: null, created_at: iso() });
      log(t, "approval.requested", "approval", id, "success", { intent_hash: s.intent_hash });
    },
    async decide(ws, id, decision, hash) {
      const t = allow(ws, "approval.decide"); effective(t);
      const a = t.approvals.find((x) => x.id === id); if (!a) throw new Error("approval not found");
      if (a.status !== "pending") throw new Error("This approval has already been resolved.");
      const s = t.simulations.find((x) => x.id === a.simulation_id)!;
      const fail = hash !== a.intent_hash ? "intent mismatch" : decision === "approved" && agentOf(t, s.agent_id).status !== "active" ? "agent not active"
        : decision === "approved" && s.notional_lamports > a.policy_snapshot.owner_approval_threshold_lamports && role !== "owner" ? "owner required" : null;
      if (fail) { log(t, "approval.decision", "approval", id, "denied", { reason: fail }); throw new Error(`Decision refused: ${fail}.`); }
      a.status = decision; a.decided_at = iso(); a.reviewer_id = "demo-user";
      log(t, `approval.${decision}`, "approval", id, "success", { intent_hash: hash, executed: false });
    },
  };
}
export { buildSampleTransaction };
