/** Deterministic JSON: object keys sorted, no whitespace. Rejects values JSON cannot represent exactly. */
export function canonical(v: unknown): string {
  if (v === null || typeof v === "boolean" || typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("non-finite number");
    return JSON.stringify(v);
  }
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  throw new Error(`cannot hash ${typeof v}`);
}
export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}
/** Binds workspace, agent, policy-relevant fields and the exact transaction bytes. */
export function intentHash(workspaceId: string, agentId: string, intent: { action: string; cluster: string; transaction: string; notional_lamports: number }): Promise<string> {
  return sha256Hex(canonical({ v: 1, workspace_id: workspaceId, agent_id: agentId, ...intent }));
}
