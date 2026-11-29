import { formatSol } from "@stone-rail/shared";
import { Alert, Badge, Button, Card, Empty } from "@stone-rail/ui";
import { agentName, allowed, toneOf, when, type PageProps } from "../common";

export function Approvals({ source, snap, ws, act, busy }: PageProps) {
  const may = allowed(snap, "approval.decide");
  return (
    <div className="stack">
      <Alert tone="warn">Approving records a decision only. Execution is disabled and no transaction is sent.</Alert>
      {!may && <p className="muted">Only an owner or admin can decide approvals.</p>}
      {snap.approvals.length === 0 && <Card title="Review queue"><Empty>No approvals yet. Request one from a passed simulation.</Empty></Card>}
      {snap.approvals.map((a) => {
        const s = snap.simulations.find((x) => x.id === a.simulation_id);
        const needsOwner = !!s && s.notional_lamports > a.policy_snapshot.owner_approval_threshold_lamports;
        return (
          <Card key={a.id} title={a.requested_action} aside={<Badge tone={toneOf(a.status)}>{a.status}</Badge>}>
            <ul className="list">
              <li><span>Intent hash</span><code>{a.intent_hash}</code></li>
              <li><span>Policy snapshot</span><span>v{a.policy_version} · ceiling {formatSol(a.policy_snapshot.max_notional_lamports)}</span></li>
              {s && <li><span>Simulation</span><span>{agentName(snap.agents, s.agent_id)} · {s.status} · {s.units_consumed ?? "?"} units · {s.adapter}</span></li>}
              {s && <li><span>Exposure</span><span>{formatSol(s.notional_lamports)} {needsOwner && <Badge tone="danger">owner approval required</Badge>}</span></li>}
              {s && <li><span>Programs</span><code>{s.program_ids.join(", ")}</code></li>}
              <li><span>Expires</span><span>{when(a.expires_at)}</span></li>
              {a.decided_at && <li><span>Decided</span><span>{when(a.decided_at)}{a.reviewer_id && ` by ${snap.members.find((m) => m.user_id === a.reviewer_id)?.email ?? a.reviewer_id}`}</span></li>}
            </ul>
            {a.status === "pending" && <div className="row">
              <Button disabled={busy || !may || (needsOwner && snap.workspace.role !== "owner")} onClick={() => void act(() => source.decide(ws, a.id, "approved", a.intent_hash), "Approved. Nothing was executed.")}>Approve</Button>
              <Button variant="danger" disabled={busy || !may} onClick={() => void act(() => source.decide(ws, a.id, "rejected", a.intent_hash), "Rejected.")}>Reject</Button>
            </div>}
          </Card>
        );
      })}
    </div>
  );
}
