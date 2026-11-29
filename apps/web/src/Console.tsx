import { ROLES, type Role } from "@stone-rail/shared";
import { Alert, Badge, Button, Card, Field } from "@stone-rail/ui";
import { useEffect, useState } from "react";
import { Link, type PageProps } from "./common";
import type { DemoSource } from "./data/demo";
import type { DataSource } from "./data/source";
import { useAsync } from "./hooks";
import { Agents } from "./pages/Agents";
import { Approvals } from "./pages/Approvals";
import { Architecture } from "./pages/Architecture";
import { Audit } from "./pages/Audit";
import { Intelligence } from "./pages/Intelligence";
import { Overview } from "./pages/Overview";
import { Settings } from "./pages/Settings";
import { Simulations } from "./pages/Simulations";

const PAGES = [["", "Overview", Overview], ["agents", "Agents", Agents], ["intelligence", "Intelligence", Intelligence], ["simulations", "Simulations", Simulations],
  ["approvals", "Approvals", Approvals], ["audit", "Audit", Audit], ["settings", "Settings", Settings], ["architecture", "Architecture", Architecture]] as const;

export function Console({ source, base, page }: { source: DataSource | DemoSource; base: string; page: string }) {
  const demo = "setRole" in source ? source : null;
  const [role, setRole] = useState<Role>(demo?.role() ?? "owner");
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useAsync(() => source.workspaces(), [source, role]);
  const ws = list.data?.find((w) => w.id === selected)?.id ?? list.data?.[0]?.id ?? "";
  const snapshot = useAsync(async () => (ws ? source.snapshot(ws) : undefined), [source, ws, role]);
  useEffect(() => setMessage(null), [page, ws, role]);
  // never render a previous tenant's data under the newly selected one
  const snap = snapshot.data?.workspace.id === ws ? snapshot.data : undefined;
  const act: PageProps["act"] = async (work, success) => {
    setBusy(true); setMessage(null);
    try { await work(); await Promise.all([snapshot.reload(), list.reload()]); setMessage({ ok: true, text: success }); return true; }
    catch (e) { await snapshot.reload(); setMessage({ ok: false, text: (e as Error).message }); return false; }
    finally { setBusy(false); }
  };
  const entry = PAGES.find(([p]) => p === page);
  const onboarding = <Onboarding source={source} onJoined={(id) => { setSelected(id); void list.reload(); }} />;
  return (
    <div>
      <div className="row">
        {list.data && list.data.length > 0 && <Field label="Workspace"><select data-testid="workspace" value={ws} onChange={(e) => setSelected(e.target.value)}>{list.data.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>}
        {demo && <Field label="View as role (demo)"><select data-testid="role" value={role} onChange={(e) => { demo.setRole(e.target.value as Role); setRole(e.target.value as Role); }}>{ROLES.map((r) => <option key={r} value={r}>{r}</option>)}</select></Field>}
        {snap && <Badge tone="accent">role: {snap.workspace.role}</Badge>}
        {snap && snap.workspace.status !== "active" && <Badge tone="danger">workspace {snap.workspace.status}</Badge>}
        <Button variant="ghost" disabled={snapshot.loading} onClick={() => void snapshot.reload()}>Refresh</Button>
      </div>
      <div className="shell">
        <nav className="side" aria-label="Console">{PAGES.map(([p, label]) => <Link key={p} to={p ? `${base}/${p}` : base} current={p === page}>{label}</Link>)}</nav>
        <main className="stack" aria-busy={snapshot.loading}>
          <h1>{entry?.[1] ?? "Page not found"}</h1>
          <div aria-live="polite">{message && <Alert tone={message.ok ? "ok" : "danger"}>{message.text}</Alert>}</div>
          {list.error || snapshot.error ? <Alert>{list.error ?? snapshot.error} <Button variant="ghost" onClick={() => { void list.reload(); void snapshot.reload(); }}>Retry</Button></Alert>
            : list.data && list.data.length === 0 ? onboarding
            : !entry ? <p>That console page does not exist. <Link to={base}>Back to overview</Link></p>
            : !snap ? <p className="muted" role="status">Loading workspace…</p>
            : (() => { const Page = entry[2]; return <Page key={ws} source={source} snap={snap} ws={ws} base={base} act={act} busy={busy} />; })()}
          {page === "settings" && source.mode === "live" && !!list.data?.length && onboarding}
        </main>
      </div>
    </div>
  );
}

function Onboarding({ source, onJoined }: { source: DataSource; onJoined: (id: string) => void }) {
  const [name, setName] = useState(""), [slug, setSlug] = useState(""), [code, setCode] = useState(""), [error, setError] = useState("");
  const go = async (work: () => Promise<string>) => { setError(""); try { onJoined(await work()); setName(""); setSlug(""); setCode(""); } catch (e) { setError((e as Error).message); } };
  return (
    <div className="grid two">
      <Card title="Create a workspace"><form className="stack" onSubmit={(e) => { e.preventDefault(); void go(() => source.createWorkspace(name, slug)); }}>
        <Field label="Workspace name"><input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Slug" hint="Lowercase letters, digits and hyphens"><input required minLength={3} maxLength={48} value={slug} onChange={(e) => setSlug(e.target.value)} /></Field>
        <Button type="submit">Create workspace</Button></form></Card>
      <Card title="Join with an invite"><form className="stack" onSubmit={(e) => { e.preventDefault(); void go(() => source.acceptInvite(code.trim())); }}>
        <Field label="Invite code"><input required value={code} onChange={(e) => setCode(e.target.value)} /></Field><Button type="submit">Accept invite</Button></form></Card>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
