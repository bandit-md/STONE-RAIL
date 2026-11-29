export const ROLES = ["owner", "admin", "operator", "viewer"] as const;
export type Role = (typeof ROLES)[number];
export const SCOPES = ["observe:read", "simulate:run", "events:write"] as const;
export type Scope = (typeof SCOPES)[number];
export const ACTIONS = ["observe", "simulate", "request_approval"] as const;
export type PolicyAction = (typeof ACTIONS)[number];
export const CLUSTERS = ["devnet", "testnet", "mainnet-beta", "localnet"] as const;
export type Cluster = (typeof CLUSTERS)[number];
export const STRATEGIES = ["arbitrage", "backrun", "liquidation", "fee", "liquidity"] as const;
export type Strategy = (typeof STRATEGIES)[number];
export type Risk = "low" | "medium" | "high";
export type AgentStatus = "draft" | "active" | "paused" | "revoked" | "error";
export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired" | "invalidated";
export type EnvName = "DEMO" | "DEV" | "PROD";

export interface Workspace { id: string; name: string; slug: string; status: string; role: Role }
export interface Member { user_id: string; email: string; role: Role }
export interface Agent {
  id: string; name: string; kind: "internal" | "external"; status: AgentStatus; purpose: string;
  environment: "demo" | "dev" | "prod"; capabilities: Scope[]; last_seen_at: string | null; created_at: string;
}
export interface Policy {
  agent_id: string; version: number; allowed_actions: PolicyAction[]; max_requests_per_minute: number;
  allowed_program_ids: string[]; max_notional_lamports: number; owner_approval_threshold_lamports: number;
  approval_ttl_seconds: number; human_approval_required: boolean; enabled: boolean; created_at: string;
}
export interface AgentEvent { id: number; agent_id: string; event_type: string; message: string; created_at: string }
export interface Features {
  /** observed facts */
  liquidity_usd: number; price_move_bps: number; compute_units_estimate: number; program_count: number; age_seconds: number;
}
export interface Opportunity {
  id: string; source: string; strategy: Strategy; summary: string; status: "open" | "dismissed" | "expired";
  observed_at: string; expires_at: string; score: number; risk: Risk; confidence: number;
  value_min_lamports: number; value_max_lamports: number; features: Features; synthetic: boolean; created_at: string;
}
export interface Simulation {
  id: string; agent_id: string; opportunity_id: string | null; policy_version: number; intent_hash: string; action: string;
  cluster: Cluster; program_ids: string[]; notional_lamports: number; adapter: "fixture" | "rpc"; status: "passed" | "failed";
  units_consumed: number | null; slot: number | null; error_class: string | null; logs_redacted: string[]; created_at: string;
}
export interface Approval {
  id: string; simulation_id: string; intent_hash: string; policy_version: number; policy_snapshot: Omit<Policy, never>;
  requested_action: string; status: ApprovalStatus; requested_by: string | null; reviewer_id: string | null;
  expires_at: string; decided_at: string | null; created_at: string;
}
export interface Snapshot {
  workspace: Workspace; members: Member[]; agents: Agent[]; policies: Policy[]; agent_events: AgentEvent[];
  opportunities: Opportunity[]; simulations: Simulation[]; approvals: Approval[]; execution_enabled: boolean;
}
export interface AuditEvent {
  id: number; actor_id: string | null; actor_type: "user" | "agent" | "system"; action: string; object_type: string;
  object_id: string | null; outcome: "success" | "denied" | "failure"; correlation_id: string | null;
  metadata_redacted: Record<string, unknown>; created_at: string;
}
export interface TokenInfo {
  id: string; agent_id: string; label: string; scopes: Scope[]; expires_at: string;
  last_used_at: string | null; revoked_at: string | null;
}

/** UI hint only. The database is the authority for every one of these. */
export const PERMISSIONS = {
  "member.manage": ["owner", "admin"],
  "agent.manage": ["owner", "admin"],
  "agent.toggle": ["owner", "admin", "operator"],
  "policy.manage": ["owner", "admin"],
  "token.manage": ["owner", "admin"],
  "opportunity.dismiss": ["owner", "admin", "operator"],
  "simulation.run": ["owner", "admin", "operator"],
  "approval.request": ["owner", "admin", "operator"],
  "approval.decide": ["owner", "admin"],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;
export const can = (role: Role, p: Permission): boolean => (PERMISSIONS[p] as readonly Role[]).includes(role);

export const LAMPORTS_PER_SOL = 1_000_000_000;
export const formatSol = (l: number): string => `${(l / LAMPORTS_PER_SOL).toLocaleString("en-GB", { maximumFractionDigits: 6 })} SOL`;
