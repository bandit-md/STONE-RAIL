import { SCOPES, type Agent, type Scope } from "@stone-rail/shared";
import { Badge, Button, Card, Drawer, Field, Table } from "@stone-rail/ui";
import { useState } from "react";
import { agentName, allowed, Link, toneOf, when, type PageProps } from "../common";

export function Agents({ source, snap, ws, base, act, busy }: PageProps) {
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<Agent | null>(null);
  const [editing, setEditing] = useState<Agent | null>(null);
  const [name, setName] = useState(""); const [purpose, setPurpose] = useState("");
  const [kind, setKind] = useState<Agent["kind"]>("external");
  const [environment, setEnvironment] = useState<Agent["environment"]>(source.mode === "demo" ? "demo" : "dev");
  const [caps, setCaps] = useState<Scope[]>(["observe:read"]);
  const manage = allowed(snap, "agent.manage"), toggle = allowed(snap, "agent.toggle");
  const create = async () => {
    if (await act(() => source.createAgent({ workspace_id: ws, name, kind, purpose, environment, capabilities: caps }), "Agent registered as a draft.")) { setCreating(false); setName(""); setPurpose(""); }
  };
  return (
    <div className="stack">
      <Card title="Agent inventory" aside={<Button disabled={!manage} title={manage ? undefined : "Requires owner or admin"} onClick={() => setCreating(true)}>Register agent</Button>}>
        <p className="muted">Internal agents are platform-managed. External agents are customer-operated and authenticate with scoped, expiring tokens.</p>
        <Table label="Agents" empty="No agents yet." head={["Agent", "Status", "Capabilities", "Policy", "Last seen", "Actions"]}
          rows={snap.agents.map((a) => {
            const p = snap.policies.find((x) => x.agent_id === a.id);
            return { key: a.id, cells: [
              <span><strong>{a.name}</strong><br /><small>{a.kind} · {a.environment} · {a.purpose || "no purpose set"}</small></span>,
              <Badge tone={toneOf(a.status)}>{a.status}</Badge>,
              <span className="row">{a.capabilities.map((c) => <Badge key={c}>{c}</Badge>)}</span>,
              p ? <Link to={`${base}/settings`}>v{p.version} · {p.max_requests_per_minute}/min</Link> : "None",
              <small>{when(a.last_seen_at)}</small>,
              a.status === "revoked" ? <small>Revoked</small> : <span className="row">
                <Button variant="ghost" disabled={busy || !toggle} onClick={() => void act(() => source.setAgentStatus(ws, a.id, a.status === "active" ? "paused" : "active"), `${a.name} ${a.status === "active" ? "paused" : "activated"}.`)}>{a.status === "active" ? "Pause" : "Activate"}</Button>
                <Button variant="ghost" disabled={busy || !manage} onClick={() => setEditing(a)}>Edit</Button>
                <Button variant="danger" disabled={busy || !manage} onClick={() => setRevoking(a)}>Revoke</Button>
              </span>,
            ] };
          })} />
      </Card>
      <Card title="Recent agent events">
        <Table label="Agent events" empty="No events reported yet. External agents send them through the API." head={["Time", "Agent", "Type", "Message"]}
          rows={snap.agent_events.map((e) => ({ key: e.id, cells: [<small>{when(e.created_at)}</small>, agentName(snap.agents, e.agent_id), e.event_type, e.message] }))} />
      </Card>
      {editing && <EditAgent agent={editing} busy={busy} onClose={() => setEditing(null)}
        onSave={async (change) => { if (await act(() => source.updateAgent(ws, editing.id, change), "Agent updated.")) setEditing(null); }} />}
      {creating && <Drawer title="Register agent" onClose={() => setCreating(false)}>
        <form className="form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <Field label="Name"><input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Type"><select value={kind} onChange={(e) => setKind(e.target.value as Agent["kind"])}><option value="external">External</option><option value="internal">Internal</option></select></Field>
          <Field label="Purpose"><input maxLength={280} value={purpose} onChange={(e) => setPurpose(e.target.value)} /></Field>
          <Field label="Environment"><select value={environment} onChange={(e) => setEnvironment(e.target.value as Agent["environment"])}><option value="demo">demo</option><option value="dev">dev</option><option value="prod">prod</option></select></Field>
          <fieldset className="wide row"><legend>Capabilities</legend>{SCOPES.map((s) => <label key={s}><input type="checkbox" checked={caps.includes(s)} onChange={(e) => setCaps(e.target.checked ? [...caps, s] : caps.filter((x) => x !== s))} /> {s}</label>)}</fieldset>
          <div className="wide"><Button type="submit" disabled={busy}>Create agent</Button></div>
        </form>
      </Drawer>}
      {revoking && <Drawer title={`Revoke ${revoking.name}?`} onClose={() => setRevoking(null)}>
        <p>Revocation is permanent. Its tokens stop working immediately and open approvals are invalidated.</p>
        <Button variant="danger" disabled={busy} onClick={() => void act(() => source.setAgentStatus(ws, revoking.id, "revoked"), "Agent revoked.").then(() => setRevoking(null))}>Revoke permanently</Button>
      </Drawer>}
    </div>
  );
}

function EditAgent({ agent, busy, onClose, onSave }: { agent: Agent; busy: boolean; onClose: () => void; onSave: (c: { name: string; purpose: string; capabilities: Scope[] }) => Promise<void> }) {
  const [name, setName] = useState(agent.name), [purpose, setPurpose] = useState(agent.purpose), [capabilities, setCapabilities] = useState<Scope[]>(agent.capabilities);
  return (
    <Drawer title={`Edit ${agent.name}`} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void onSave({ name, purpose, capabilities }); }}>
        <Field label="Name"><input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Purpose"><input maxLength={280} value={purpose} onChange={(e) => setPurpose(e.target.value)} /></Field>
        <fieldset className="wide row"><legend>Capabilities</legend>{SCOPES.map((s) => <label key={s}><input type="checkbox" checked={capabilities.includes(s)} onChange={(e) => setCapabilities(e.target.checked ? [...capabilities, s] : capabilities.filter((x) => x !== s))} /> {s}</label>)}</fieldset>
        <div className="wide"><Button type="submit" disabled={busy}>Save changes</Button></div>
      </form>
    </Drawer>
  );
}
