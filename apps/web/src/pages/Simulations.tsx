import { buildSampleTransaction } from "@stone-rail/chain-adapter";
import { CLUSTERS, formatSol, type Cluster } from "@stone-rail/shared";
import { Alert, Badge, Button, Card, Field, Table } from "@stone-rail/ui";
import { useState } from "react";
import { agentName, allowed, Link, short, toneOf, when, type PageProps } from "../common";

export function Simulations({ source, snap, ws, base, act, busy }: PageProps) {
  const runnable = snap.agents.filter((a) => a.status === "active" && a.capabilities.includes("simulate:run"));
  const [agent, setAgent] = useState(""), [opportunity, setOpportunity] = useState("");
  const [action, setAction] = useState("Review sample memo"), [cluster, setCluster] = useState<Cluster>("devnet");
  const [transaction, setTransaction] = useState(""), [lamports, setLamports] = useState("0");
  const may = allowed(snap, "simulation.run");
  const agentId = agent || runnable[0]?.id || "";
  const run = () => act(async () => {
    await source.simulate({ workspace_id: ws, agent_id: agentId, opportunity_id: opportunity || null, idempotency_key: crypto.randomUUID(),
      intent: { action, cluster, transaction: transaction.trim(), notional_lamports: Number(lamports) } });
  }, "Simulation recorded. Nothing was signed or broadcast.");
  return (
    <div className="stack">
      <Card title="Run a simulation">
        <Alert tone="warn">Simulation estimates execution against one RPC state. It does not predict landing or profit, and never signs or sends.</Alert>
        {!may ? <p className="muted">Your role cannot run simulations.</p> : runnable.length === 0 ? <p className="muted">Activate an agent with the simulate:run capability first.</p> :
        <form className="form" onSubmit={(e) => { e.preventDefault(); void run(); }}>
          <Field label="Agent"><select value={agentId} onChange={(e) => setAgent(e.target.value)}>{runnable.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
          <Field label="Linked opportunity"><select value={opportunity} onChange={(e) => setOpportunity(e.target.value)}><option value="">None</option>{snap.opportunities.filter((o) => o.status === "open").map((o) => <option key={o.id} value={o.id}>{o.summary}</option>)}</select></Field>
          <Field label="Requested action"><input required maxLength={120} value={action} onChange={(e) => setAction(e.target.value)} /></Field>
          <Field label="Cluster"><select value={cluster} onChange={(e) => setCluster(e.target.value as Cluster)}>{CLUSTERS.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
          <div className="wide"><Field label="Unsigned transaction (base64)" hint="Signed transactions are refused. Never paste a private key or seed phrase."><textarea required rows={4} spellCheck={false} value={transaction} onChange={(e) => setTransaction(e.target.value)} /></Field></div>
          <Field label="Declared exposure (lamports)"><input type="number" min={0} required value={lamports} onChange={(e) => setLamports(e.target.value)} /></Field>
          <div className="row"><Button variant="ghost" onClick={() => { setTransaction(buildSampleTransaction()); setLamports("0"); setAction("Review sample memo"); }}>Sample memo</Button>
            <Button variant="ghost" onClick={() => { setTransaction(buildSampleTransaction({ lamports: 750_000_000 })); setLamports("750000000"); setAction("Review sample transfer"); }}>Sample transfer</Button></div>
          <div className="wide"><Button type="submit" disabled={busy}>Run simulation</Button></div>
        </form>}
      </Card>
      <Card title="Simulation history">
        <Table label="Simulations" empty="No simulations yet." head={["Run", "Result", "Logs", "Intent hash", "Approval"]}
          rows={snap.simulations.map((s) => {
            const approval = snap.approvals.find((a) => a.simulation_id === s.id);
            return { key: s.id, cells: [
              <span><strong>{s.action}</strong><br /><small>{agentName(snap.agents, s.agent_id)} · {s.cluster} · {formatSol(s.notional_lamports)} · {when(s.created_at)}</small></span>,
              <span><Badge tone={toneOf(s.status)}>{s.status}</Badge><br /><small>{s.units_consumed ?? "?"} units{s.error_class ? ` · ${s.error_class}` : ""} · {s.adapter}</small></span>,
              <details><summary>{s.logs_redacted.length} lines</summary><pre className="mono">{s.logs_redacted.join("\n")}</pre></details>,
              <code title={s.intent_hash}>{short(s.intent_hash)}</code>,
              approval ? <Link to={`${base}/approvals`}><Badge tone={toneOf(approval.status)}>{approval.status}</Badge></Link>
                : <Button variant="ghost" disabled={busy || s.status !== "passed" || !allowed(snap, "approval.request")} onClick={() => void act(() => source.requestApproval(ws, s.id), "Approval requested.")}>Request approval</Button>,
            ] };
          })} />
      </Card>
    </div>
  );
}
