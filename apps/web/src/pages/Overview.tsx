import { Badge, Card, Empty } from "@stone-rail/ui";
import { agentName, allowed, Link, toneOf, when, type PageProps } from "../common";
import { useAsync } from "../hooks";

export function Overview({ source, snap, ws, base }: PageProps) {
  const audit = useAsync(() => source.audit(ws), [source, ws, snap]);
  const active = snap.agents.filter((a) => a.status === "active").length;
  const metrics: [string, string, string, string][] = [
    ["Active agents", `${active} / ${snap.agents.length}`, "Tenant scoped", "agents"],
    ["Open opportunities", String(snap.opportunities.filter((o) => o.status === "open").length), source.mode === "demo" ? "Synthetic observations" : "Ingested observations", "intelligence"],
    ["Pending approvals", String(snap.approvals.filter((a) => a.status === "pending").length), "Human gate required", "approvals"],
    ["Execution", "Disabled", "No signer exists", "architecture"],
  ];
  return (
    <div className="stack">
      <div className="grid">{metrics.map(([label, value, note, to]) => (
        <Card key={label}><small>{label}</small><div className="metric" data-testid={`metric-${to}`}>{value}</div><Link to={`${base}/${to}`}>{note}</Link></Card>
      ))}</div>
      <div className="grid two">
        <Card title="Agent deployment">
          {snap.agents.length === 0 ? <Empty>No agents yet. Register one on the Agents page.</Empty> :
            <ul className="list">{snap.agents.map((a) => <li key={a.id}><span>{a.name} <small>{a.kind}</small></span><Badge tone={toneOf(a.status)}>{a.status}</Badge></li>)}</ul>}
          {snap.agent_events.length > 0 && <ul className="list">{snap.agent_events.slice(0, 5).map((e) => <li key={e.id}><span>{agentName(snap.agents, e.agent_id)}: {e.event_type} {e.message}</span><small>{when(e.created_at)}</small></li>)}</ul>}
        </Card>
        <Card title="Recent audit events">
          {audit.error ? <Empty>{audit.error}</Empty> : !audit.data ? <Empty>Loading…</Empty> : audit.data.length === 0 ? <Empty>No events yet.</Empty> :
            <ul className="list">{audit.data.slice(0, 6).map((e) => <li key={e.id}><span className="mono">{e.action}</span><small>{when(e.created_at)}</small></li>)}</ul>}
        </Card>
      </div>
      {!allowed(snap, "simulation.run") && <p className="muted">Your role is read-only in this workspace.</p>}
    </div>
  );
}
