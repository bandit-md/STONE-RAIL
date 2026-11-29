import type { AuditEvent } from "@stone-rail/shared";
import { Alert, Badge, Button, Card, Empty, Field, Table } from "@stone-rail/ui";
import { useEffect, useState } from "react";
import { short, toneOf, when, type PageProps } from "../common";
import { useAsync } from "../hooks";

export function Audit({ source, snap, ws }: PageProps) {
  const [action, setAction] = useState(""), [actor, setActor] = useState("");
  const first = useAsync(() => source.audit(ws, { action, actor }), [source, ws, snap, action, actor]);
  const [older, setOlder] = useState<AuditEvent[]>([]), [more, setMore] = useState(true), [error, setError] = useState("");
  useEffect(() => { setOlder([]); setMore(true); setError(""); }, [ws, action, actor, snap]);
  const events = [...(first.data ?? []), ...older];
  const load = async () => {
    try { const next = await source.audit(ws, { action, actor, before: events[events.length - 1]!.id }); setOlder((o) => [...o, ...next]); setMore(next.length >= 50); }
    catch (e) { setError((e as Error).message); }
  };
  return (
    <Card title="Audit journal" aside={<Badge tone="accent">append-only</Badge>}>
      <div className="form">
        <Field label="Search action"><input value={action} maxLength={60} placeholder="e.g. approval" onChange={(e) => setAction(e.target.value)} /></Field>
        <Field label="Actor"><select value={actor} onChange={(e) => setActor(e.target.value)}><option value="">Everyone</option>{snap.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.email || m.user_id}</option>)}</select></Field>
      </div>
      {(first.error || error) && <Alert>{first.error || error}</Alert>}
      {first.loading && !first.data ? <Empty>Loading…</Empty> :
        <Table label="Audit events" empty="No matching events." head={["Time", "Actor", "Action", "Object", "Outcome", "Correlation"]}
          rows={events.map((e) => ({ key: e.id, cells: [
            <small>{when(e.created_at)}</small>,
            <span>{snap.members.find((m) => m.user_id === e.actor_id)?.email ?? e.actor_type}</span>,
            <code>{e.action}</code>, <small>{e.object_type} {e.object_id ? short(e.object_id) : ""}</small>,
            <Badge tone={toneOf(e.outcome)}>{e.outcome}</Badge>, <code>{e.correlation_id?.slice(0, 8) ?? "n/a"}</code>,
          ] }))} />}
      {events.length >= 50 && more && <Button variant="ghost" onClick={() => void load()}>Load older events</Button>}
    </Card>
  );
}
