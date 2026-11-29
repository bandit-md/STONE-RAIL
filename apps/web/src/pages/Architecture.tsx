import { Card, Table } from "@stone-rail/ui";

export const LAYERS: [string, string, string][] = [
  ["Browser", "Renders workspace data and collects intent", "Untrusted client"],
  ["Cloudflare Pages", "Serves the static frontend", "Public edge"],
  ["Cloudflare Worker", "Validates, rate-limits and routes requests", "Application boundary"],
  ["Supabase Auth", "Identity and sessions", "Identity provider"],
  ["Postgres", "Tenant data, policy checks, workflow state, audit", "Primary data boundary (RLS)"],
  ["Solana adapter", "Read-only RPC and simulation", "External, read-only"],
  ["Execution service", "Not built. Would need an isolated signer", "Disabled"],
];
export const Strip = () => (
  <ol className="strip">{[["Cloudflare", "Pages and Worker"], ["Supabase", "Auth, Postgres, RLS"], ["Agent gateway", "Scoped tokens"], ["Policy engine", "Limits and approvals"], ["Solana RPC", "Read and simulate"], ["Execution", "Disabled"]].map(([a, b]) => <li key={a}><b>{a}</b><small>{b}</small></li>)}</ol>
);
export function Architecture() {
  return (
    <div className="stack">
      <Card title="Data flow"><Strip /></Card>
      <Card title="Service boundaries"><Table label="Boundaries" empty="" head={["Layer", "Responsibility", "Trust boundary"]} rows={LAYERS.map(([a, b, c]) => ({ key: a, cells: [a, b, c] }))} /></Card>
      <Card title="Lifecycle"><ol><li>Observe</li><li>Score with explainable rules</li><li>Simulate an unsigned transaction</li><li>Approve, bound to intent hash, policy version and expiry</li><li>Execute: not available</li><li>Audit every transition</li></ol></Card>
      <Card title="Security controls"><ul>
        <li>Row Level Security on every table, with no direct client writes.</li><li>Agent tokens stored only as hashes, scoped, expiring, revocable and rate-limited.</li>
        <li>No private keys or seed phrases are requested or stored.</li><li>Service credentials and RPC URLs stay on the server.</li><li>Agent output is a proposal, never authorisation.</li></ul></Card>
    </div>
  );
}
