import { Card } from "@stone-rail/ui";
import { Link } from "../common";
import { Strip } from "./Architecture";

export function Landing({ live }: { live: boolean }) {
  return (
    <main className="stack">
      <section className="hero"><div className="eyebrow">PRIVATE SOLANA INFRASTRUCTURE</div><h1>One rail. Isolated by design.</h1>
        <p>A multi-tenant control plane for AI agents and MEV research on Solana. Observe, simulate, approve and audit. Execution is not included.</p>
        <div className="row"><Link className="btn primary" to={live ? "/demo" : "/app"}>Open the demo</Link>{live && <Link className="btn ghost" to="/app">Sign in</Link>}</div></section>
      <Strip />
      <div className="grid three">
        <Card title="Isolated workspaces"><p className="muted">Memberships, roles, policies, tokens and journals are separated per tenant and enforced in the database.</p></Card>
        <Card title="Explainable intelligence"><p className="muted">Every score shows its observed inputs and weights. Estimates are labelled as estimates.</p></Card>
        <Card title="Human approval gate"><p className="muted">Decisions bind to one exact intent hash, policy version and expiry, and can be used once.</p></Card>
      </div>
      <Card title="Security posture"><ul><li>No signing, key custody or broadcasting anywhere in this release.</li><li>The demo runs on synthetic data in your browser.</li><li>Simulation never implies profitability or landing.</li></ul></Card>
    </main>
  );
}
