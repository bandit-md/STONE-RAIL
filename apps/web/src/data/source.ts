import type { AuditEvent, PolicyInput, Role, SimulationRequest, Snapshot, TokenInfo, Workspace, Simulation, Scope } from "@stone-rail/shared";

export interface NewAgent { workspace_id: string; name: string; kind: "internal" | "external"; purpose: string; environment: "demo" | "dev" | "prod"; capabilities: Scope[] }
export interface NewToken { workspace_id: string; agent_id: string; label: string; scopes: Scope[]; ttl_days: number }
export interface AuditQuery { before?: number; action?: string; actor?: string }

export interface DataSource {
  readonly mode: "demo" | "live";
  workspaces(): Promise<Workspace[]>;
  snapshot(ws: string): Promise<Snapshot>;
  audit(ws: string, q?: AuditQuery): Promise<AuditEvent[]>;
  createWorkspace(name: string, slug: string): Promise<string>;
  invite(ws: string, email: string, role: Exclude<Role, "owner">): Promise<string>;
  acceptInvite(code: string): Promise<string>;
  setMemberRole(ws: string, user: string, role: Role | null): Promise<void>;
  renameWorkspace(ws: string, name: string): Promise<void>;
  createAgent(a: NewAgent): Promise<void>;
  updateAgent(ws: string, agent: string, change: { name: string; purpose: string; capabilities: Scope[] }): Promise<void>;
  setAgentStatus(ws: string, agent: string, status: "active" | "paused" | "revoked"): Promise<void>;
  setPolicy(ws: string, agent: string, p: PolicyInput): Promise<void>;
  tokens(ws: string): Promise<TokenInfo[]>;
  issueToken(t: NewToken): Promise<string>;
  revokeToken(ws: string, id: string): Promise<void>;
  dismissOpportunity(ws: string, id: string): Promise<void>;
  simulate(r: SimulationRequest): Promise<Simulation>;
  requestApproval(ws: string, simulation: string): Promise<void>;
  decide(ws: string, approval: string, decision: "approved" | "rejected", intentHash: string): Promise<void>;
}
