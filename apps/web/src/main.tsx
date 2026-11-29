import { Alert, Badge, Button, Card, Field } from "@stone-rail/ui";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { Link } from "./common";
import { Console } from "./Console";
import { apiSource } from "./data/api";
import { supabaseAuth, type Auth } from "./data/auth";
import { demoSource } from "./data/demo";
import { usePath } from "./hooks";
import { Landing } from "./pages/Landing";

declare global { interface Window { STONE_RAIL_CONFIG?: { environment: string; apiUrl: string; supabaseUrl: string; supabaseAnonKey: string } } }
const config = window.STONE_RAIL_CONFIG;
const live = !!(config?.apiUrl && config.supabaseUrl && config.supabaseAnonKey);
const demo = demoSource();
let onSignedOut = () => {};
const auth: Auth | null = live ? supabaseAuth(config.supabaseUrl, config.supabaseAnonKey, () => onSignedOut()) : null;
const api = auth ? apiSource(config!.apiUrl, auth) : null;

function SignIn({ auth, done }: { auth: Auth; done: () => void }) {
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [create, setCreate] = useState(false);
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setMessage("");
    try {
      if (!create) await auth.signIn(email, password);
      else if ((await auth.signUp(email, password)) === "confirm_email") { setMessage("Check your email to confirm the account, then sign in."); setCreate(false); return; }
      setPassword(""); done();
    } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <main className="stack hero"><h1>{create ? "Create account" : "Sign in"}</h1><Card>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label="Email"><input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><input type="password" required minLength={12} autoComplete={create ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {message && <Alert tone="warn">{message}</Alert>}
        <div className="row"><Button type="submit" disabled={busy}>{create ? "Create account" : "Sign in"}</Button><Button variant="ghost" onClick={() => setCreate(!create)}>{create ? "I have an account" : "Create an account"}</Button></div>
      </form></Card></main>
  );
}

function App() {
  const path = usePath();
  const [, setTick] = useState(0);
  onSignedOut = () => setTick((n) => n + 1);
  const match = /^\/(app|demo)(?:\/([a-z]*))?$/.exec(path);
  // /demo is always synthetic. /app is live when configured, synthetic otherwise.
  const useDemo = match ? match[1] === "demo" || !live : !live;
  const environment = match && useDemo ? "DEMO" : (config?.environment || "DEMO").toUpperCase();
  return (
    <div className="wrap">
      <header className="topbar"><Link to="/" className="brand"><span className="logo" aria-hidden={true}>S</span> STONE RAIL</Link>
        <div className="row"><span data-testid="environment"><Badge tone="accent">{environment}</Badge></span>
          {match && !useDemo && auth?.email() && <span className="row"><small>{auth.email()}</small><Button variant="ghost" onClick={() => void auth.signOut()}>Sign out</Button></span>}</div></header>
      {(environment === "DEMO") && <div className="banner"><Alert tone="warn">Synthetic data. No RPC, wallet, signing, credentials or broadcasting are connected. Changes reset when you reload.</Alert></div>}
      {path === "/" ? <Landing live={live} />
        : !match ? <main className="hero"><h1>Page not found</h1><Link to="/">Return home</Link></main>
        : useDemo ? <Console key="demo" source={demo} base={`/${match[1]}`} page={match[2] ?? ""} />
        : auth!.email() ? <Console key={auth!.email()!} source={api!} base="/app" page={match[2] ?? ""} />
        : <SignIn auth={auth!} done={() => setTick((n) => n + 1)} />}
      <footer className="foot">STONE RAIL · Execution is disabled · Not financial advice</footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
