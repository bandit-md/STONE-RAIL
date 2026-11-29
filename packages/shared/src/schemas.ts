import { z } from "zod";
import { ACTIONS, CLUSTERS, ROLES, SCOPES, STRATEGIES } from "./domain";

const uuid = z.string().uuid();
const base58Key = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "not a base58 public key");
const lamports = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const unique = <T>(a: T[]) => new Set(a).size === a.length;
const scopes = z.array(z.enum(SCOPES)).max(SCOPES.length).refine(unique, "duplicate scope");

export const createWorkspace = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/, "3-48 lowercase letters, digits or hyphens"),
}).strict();
export const updateWorkspace = z.object({ name: z.string().trim().min(2).max(80) }).strict();
export const createInvite = z.object({ email: z.string().email().max(200), role: z.enum(["admin", "operator", "viewer"]) }).strict();
export const acceptInvite = z.object({ code: z.string().regex(/^[0-9a-f]{48}$/, "invalid invite code") }).strict();
export const setMemberRole = z.object({ role: z.enum(ROLES).nullable() }).strict();
export const createAgent = z.object({
  workspace_id: uuid, name: z.string().trim().min(2).max(80), kind: z.enum(["internal", "external"]),
  purpose: z.string().max(280).default(""), environment: z.enum(["demo", "dev", "prod"]), capabilities: scopes,
}).strict();
export const updateAgent = z.object({ name: z.string().trim().min(2).max(80), purpose: z.string().max(280), capabilities: scopes }).strict();
export const agentStatus = z.object({ status: z.enum(["active", "paused", "revoked"]) }).strict();
export const policyInput = z.object({
  allowed_actions: z.array(z.enum(ACTIONS)).refine(unique, "duplicate action"),
  max_requests_per_minute: z.number().int().min(1).max(600),
  allowed_program_ids: z.array(base58Key).max(50),
  max_notional_lamports: lamports,
  owner_approval_threshold_lamports: lamports,
  approval_ttl_seconds: z.number().int().min(60).max(86400),
}).strict();
export type PolicyInput = z.infer<typeof policyInput>;
export const issueToken = z.object({
  workspace_id: uuid, agent_id: uuid, label: z.string().trim().min(1).max(80),
  scopes: scopes.refine((a) => a.length > 0, "choose at least one scope"), ttl_days: z.number().int().min(1).max(90),
}).strict();
export const agentEvent = z.object({
  type: z.enum(["heartbeat", "status", "observation", "error"]), message: z.string().max(500).default(""),
}).strict();
export const features = z.object({
  liquidity_usd: z.number().min(0).max(1e12), price_move_bps: z.number().min(0).max(100000),
  compute_units_estimate: z.number().int().min(0).max(1_400_000), program_count: z.number().int().min(1).max(64),
  age_seconds: z.number().min(0).max(86400),
}).strict();
export const ingestOpportunity = z.object({
  workspace_id: uuid, dedupe_key: z.string().min(1).max(120), source: z.string().min(1).max(80),
  strategy: z.enum(STRATEGIES), summary: z.string().min(1).max(280), observed_at: z.string().datetime({ offset: true }),
  ttl_seconds: z.number().int().min(10).max(3600), value_min_lamports: lamports, value_max_lamports: lamports,
  features, synthetic: z.boolean(),
}).strict().refine((v) => v.value_max_lamports >= v.value_min_lamports, { message: "max below min", path: ["value_max_lamports"] });
export const intent = z.object({
  action: z.string().trim().min(1).max(120), cluster: z.enum(CLUSTERS),
  /** base64 UNSIGNED transaction (all signature slots zero) */
  transaction: z.string().min(1).max(1700).regex(/^[A-Za-z0-9+/]+={0,2}$/, "must be base64"),
  notional_lamports: lamports,
}).strict();
export const simulationRequest = z.object({
  workspace_id: uuid, agent_id: uuid, opportunity_id: uuid.nullable().default(null),
  idempotency_key: z.string().min(8).max(80), intent,
}).strict();
export type SimulationRequest = z.infer<typeof simulationRequest>;
export const agentSimulationRequest = z.object({
  opportunity_id: uuid.nullable().default(null), idempotency_key: z.string().min(8).max(80), intent,
}).strict();
export const approvalRequest = z.object({ workspace_id: uuid, simulation_id: uuid }).strict();
export const approvalDecision = z.object({
  workspace_id: uuid, decision: z.enum(["approved", "rejected"]), intent_hash: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();
export const platformStatus = z.object({ status: z.enum(["active", "suspended", "closed"]) }).strict();
export const platformSwitch = z.object({ enabled: z.boolean() }).strict();
