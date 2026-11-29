import { MEMO_PROGRAM, SYSTEM_PROGRAM } from "@stone-rail/chain-adapter";
import { ACTIONS, ROLES, SCOPES, type Agent, type Policy, type PolicyAction, type Role, type Scope } from "@stone-rail/shared";
import { Alert, Badge, Button, Card, Empty, Field, Table } from "@stone-rail/ui";
import { useEffect, useState } from "react";
import { agentName, allowed, when, type PageProps } from "../common";
import { useAsync } from "../hooks";

export function Settings(props: PageProps) {
  return <div className="stack"><WorkspaceName key={props.ws} {...props} /><Members {...props} /><Policies {...props} /><Tokens {...props} /></div>;
}

function WorkspaceName({ source, snap, ws, act, busy }: PageProps) {
  const [name, setName] = useState(snap.workspace.name);
  const may = allowed(snap, "member.manage");
  return (
    <Card title="Workspace">
      <form className="form" onSubmit={(e) => { e.preventDefault(); void act(() => source.renameWorkspace(ws, name), "Workspace renamed."); }}>
        <Field label="Display name"><input required minLength={2} maxLength={80} disabled={!may} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div><Button type="submit" disabled={busy || !may}>Rename</Button></div>
      </form>
    </Card>
  );
}

function Members({ source, snap, ws, act, busy }: PageProps) {
  const [email, setEmail] = useState(""), [role, setRole] = useState<Exclude<Role, "owner">>("viewer"), [code, setCode] = useState("");
  useEffect(() => setCode(""), [ws]);
  const may = allowed(snap, "member.manage"), owner = snap.workspace.role === "owner";
  return (
    <Card title="Members and roles">
      <Table label="Members" empty="No members." head={["Member", "Role", ""]} rows={snap.members.map((m) => ({ key: m.user_id, cells: [
        m.email || m.user_id,
        <select aria-label={`Role for ${m.email}`} value={m.role} disabled={busy || !may || (m.role === "owner" && !owner)} onChange={(e) => void act(() => source.setMemberRole(ws, m.user_id, e.target.value as Role), "Role updated.")}>
          {ROLES.map((r) => <option key={r} value={r} disabled={r === "owner" && !owner}>{r}</option>)}</select>,
        <Button variant="danger" disabled={busy || !may || (m.role === "owner" && !owner)} onClick={() => void act(() => source.setMemberRole(ws, m.user_id, null), "Member removed.")}>Remove</Button>,
      ] }))} />
      {may && <form className="form" onSubmit={(e) => { e.preventDefault(); void act(async () => setCode(await source.invite(ws, email, role)), "Invite created."); }}>
        <Field label="Invite email"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Role"><select value={role} onChange={(e) => setRole(e.target.value as Exclude<Role, "owner">)}><option value="viewer">viewer</option><option value="operator">operator</option><option value="admin">admin</option></select></Field>
        <div className="wide"><Button type="submit" disabled={busy}>Create invite</Button></div>
      </form>}
      {code && <Alert tone="ok">Share this one-time code with the invitee. It is not shown again.<code className="secret" data-testid="invite-code">{code}</code></Alert>}
    </Card>
  );
}

function Policies(props: PageProps) {
  const live = props.snap.agents.filter((a) => a.status !== "revoked");
  const [selected, setSelected] = useState("");
  const agent = live.find((a) => a.id === selected) ?? live[0];
  const policy = props.snap.policies.find((p) => p.agent_id === agent?.id);
  return (
    <Card title="Agent policies" aside={policy && <Badge tone="accent">version {policy.version}</Badge>}>
      {!agent || !policy ? <Empty>No agents to configure.</Empty> : <div className="stack">
        <Field label="Agent"><select value={agent.id} onChange={(e) => setSelected(e.target.value)}>{live.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        <PolicyForm key={`${agent.id}:${policy.version}`} {...props} agent={agent} policy={policy} />
      </div>}
    </Card>
  );
}
function PolicyForm({ source, snap, ws, act, busy, agent, policy }: PageProps & { agent: Agent; policy: Policy }) {
  const [actions, setActions] = useState<PolicyAction[]>(policy.allowed_actions);
  const [rpm, setRpm] = useState(String(policy.max_requests_per_minute));
  const [programs, setPrograms] = useState(policy.allowed_program_ids.join("\n"));
  const [ceiling, setCeiling] = useState(String(policy.max_notional_lamports));
  const [threshold, setThreshold] = useState(String(policy.owner_approval_threshold_lamports));
  const [ttl, setTtl] = useState(String(policy.approval_ttl_seconds));
  const may = allowed(snap, "policy.manage");
  const save = () => act(() => source.setPolicy(ws, agent.id, { allowed_actions: actions, max_requests_per_minute: Number(rpm), allowed_program_ids: [...new Set(programs.split(/[\s,]+/).filter(Boolean))],
    max_notional_lamports: Number(ceiling), owner_approval_threshold_lamports: Number(threshold), approval_ttl_seconds: Number(ttl) }), "Policy saved as a new version. Open approvals for this agent were invalidated.");
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <fieldset className="wide row"><legend>Allowed actions</legend>{ACTIONS.map((a) => <label key={a}><input type="checkbox" disabled={!may} checked={actions.includes(a)} onChange={(e) => setActions(e.target.checked ? [...actions, a] : actions.filter((x) => x !== a))} /> {a}</label>)}</fieldset>
      <Field label="Requests per minute"><input type="number" required min={1} max={600} disabled={!may} value={rpm} onChange={(e) => setRpm(e.target.value)} /></Field>
      <Field label="Approval expiry (seconds)"><input type="number" required min={60} max={86400} disabled={!may} value={ttl} onChange={(e) => setTtl(e.target.value)} /></Field>
      <Field label="Exposure ceiling (lamports)"><input type="number" required min={0} disabled={!may} value={ceiling} onChange={(e) => setCeiling(e.target.value)} /></Field>
      <Field label="Owner approval above (lamports)"><input type="number" required min={0} disabled={!may} value={threshold} onChange={(e) => setThreshold(e.target.value)} /></Field>
      <div className="wide"><Field label="Allowed program IDs (one per line)" hint="Empty means nothing can be simulated."><textarea rows={3} disabled={!may} value={programs} onChange={(e) => setPrograms(e.target.value)} /></Field></div>
      <div className="wide row"><Button variant="ghost" disabled={!may} onClick={() => setPrograms(`${MEMO_PROGRAM}\n${SYSTEM_PROGRAM}`)}>Use sample programs</Button><Button type="submit" disabled={busy || !may}>Save policy</Button></div>
      <p className="wide muted">Human approval is always required and cannot be switched off.</p>
    </form>
  );
}

function Tokens({ source, snap, ws, act, busy }: PageProps) {
  const may = allowed(snap, "token.manage");
  const tokens = useAsync(async () => (may ? source.tokens(ws) : []), [source, ws, snap, may]);
  const external = snap.agents.filter((a) => a.kind === "external" && a.status !== "revoked");
  const [selected, setSelected] = useState(""), [label, setLabel] = useState(""), [days, setDays] = useState("30");
  const [scopes, setScopes] = useState<Scope[]>(["observe:read"]), [secret, setSecret] = useState("");
  useEffect(() => { setSecret(""); setSelected(""); }, [ws, may]);
  const agent = external.find((a) => a.id === selected) ?? external[0];
  if (!may) return <Card title="External agent tokens"><Empty>Only an owner or admin can view or issue tokens.</Empty></Card>;
  return (
    <Card title="External agent tokens">
      {tokens.error && <Alert>{tokens.error}</Alert>}
      <Table label="Tokens" empty="No tokens issued." head={["Label", "Agent", "Scopes", "Expires", "Last used", ""]} rows={(tokens.data ?? []).map((t) => ({ key: t.id, cells: [
        t.label, agentName(snap.agents, t.agent_id), t.scopes.join(", "), <small>{when(t.expires_at)}</small>, <small>{when(t.last_used_at)}</small>,
        t.revoked_at ? <Badge tone="danger">revoked</Badge> : <Button variant="danger" disabled={busy} onClick={() => void act(() => source.revokeToken(ws, t.id), "Token revoked.")}>Revoke</Button>,
      ] }))} />
      {!agent ? <Empty>Register an external agent to issue a token.</Empty> :
      <form className="form" onSubmit={(e) => { e.preventDefault(); void act(async () => setSecret(await source.issueToken({ workspace_id: ws, agent_id: agent.id, label, scopes: scopes.filter((s) => agent.capabilities.includes(s)), ttl_days: Number(days) })), "Token issued."); }}>
        <Field label="Token agent"><select value={agent.id} onChange={(e) => setSelected(e.target.value)}>{external.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        <Field label="Token label"><input required maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
        <Field label="Lifetime (days)"><input type="number" required min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
        <fieldset className="row"><legend>Scopes</legend>{SCOPES.filter((s) => agent.capabilities.includes(s)).map((s) => <label key={s}><input type="checkbox" checked={scopes.includes(s)} onChange={(e) => setScopes(e.target.checked ? [...scopes, s] : scopes.filter((x) => x !== s))} /> {s}</label>)}</fieldset>
        <div className="wide"><Button type="submit" disabled={busy}>Issue token</Button></div>
      </form>}
      {secret && <Alert tone="ok">Copy this now. Only its hash is stored, so it cannot be shown again.{source.mode === "demo" && " (Demo placeholder: it works nowhere.)"}<code className="secret" data-testid="token-secret">{secret}</code><Button variant="ghost" onClick={() => setSecret("")}>I have saved it</Button></Alert>}
    </Card>
  );
}
