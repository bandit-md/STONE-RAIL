import { formatSol, scoreOpportunity, SCORING_VERSION, STRATEGIES, type Opportunity } from "@stone-rail/shared";
import { Badge, Button, Card, Drawer, Field, Table } from "@stone-rail/ui";
import { useState } from "react";
import { allowed, toneOf, when, type PageProps } from "../common";

const WINDOWS: Record<string, number> = { all: Infinity, "5m": 300_000, "1h": 3_600_000, "24h": 86_400_000 };
export function Intelligence({ source, snap, ws, act, busy }: PageProps) {
  const [status, setStatus] = useState("all"), [risk, setRisk] = useState("all"), [strategy, setStrategy] = useState("all"), [span, setSpan] = useState("all");
  const [open, setOpen] = useState<Opportunity | null>(null);
  const rows = snap.opportunities.filter((o) => (status === "all" || o.status === status) && (risk === "all" || o.risk === risk) &&
    (strategy === "all" || o.strategy === strategy) && Date.now() - Date.parse(o.observed_at) <= WINDOWS[span]!);
  const filter = (label: string, value: string, set: (v: string) => void, options: readonly string[]) => (
    <Field label={label}><select value={value} onChange={(e) => set(e.target.value)}>{options.map((o) => <option key={o} value={o}>{o}</option>)}</select></Field>);
  const explained = open ? scoreOpportunity(open.features) : null;
  return (
    <div className="stack">
      <Card title="MEV opportunity feed" aside={<Badge tone="warn">Not a profit forecast</Badge>}>
        <div className="grid">
          {filter("Status", status, setStatus, ["all", "open", "dismissed", "expired"])}
          {filter("Risk band", risk, setRisk, ["all", "low", "medium", "high"])}
          {filter("Strategy", strategy, setStrategy, ["all", ...STRATEGIES])}
          {filter("Observed within", span, setSpan, Object.keys(WINDOWS))}
        </div>
        <Table label="Opportunities" empty="No opportunities match these filters." head={["Observation", "Score", "Risk", "Estimated value", "Status", ""]}
          rows={rows.map((o) => ({ key: o.id, cells: [
            <span><strong>{o.summary}</strong><br /><small>{o.strategy} · {o.source} · {when(o.observed_at)} {o.synthetic && <Badge tone="accent">synthetic</Badge>}</small></span>,
            <span>{o.score}/100<br /><small>confidence {Math.round(o.confidence * 100)}%</small></span>,
            <Badge tone={toneOf(o.risk)}>{o.risk}</Badge>,
            <small>{formatSol(o.value_min_lamports)} to {formatSol(o.value_max_lamports)}</small>,
            <Badge tone={toneOf(o.status)}>{o.status}</Badge>,
            <Button variant="ghost" onClick={() => setOpen(o)}>Explain</Button>,
          ] }))} />
      </Card>
      {open && explained && <Drawer title={open.summary} onClose={() => setOpen(null)}>
        <div className="stack">
          <section><h3>Observed facts</h3><Table label="Features" empty="" head={["Feature", "Observed", "Weight", "Points"]}
            rows={explained.breakdown.map((b) => ({ key: b.key, cells: [b.label, b.observed, `${b.weight * 100}%`, b.points] }))} /></section>
          <section><h3>Estimates</h3><p>Value range {formatSol(open.value_min_lamports)} to {formatSol(open.value_max_lamports)}, before fees, tips and failure risk.</p></section>
          <section><h3>Generated labels</h3><p>Score {open.score}/100, {open.risk} risk, data confidence {Math.round(open.confidence * 100)}%. Produced by deterministic rules ({SCORING_VERSION}), not a model, and never a guarantee.</p></section>
          {open.status === "open" && <Button variant="ghost" disabled={busy || !allowed(snap, "opportunity.dismiss")} onClick={() => void act(() => source.dismissOpportunity(ws, open.id), "Opportunity dismissed.").then(() => setOpen(null))}>Dismiss</Button>}
        </div>
      </Drawer>}
    </div>
  );
}
