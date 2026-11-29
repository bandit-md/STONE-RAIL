/** Supabase Auth over its REST API. The session lives in sessionStorage, so it ends with the tab. */
interface Session { access_token: string; refresh_token: string; expires_at: number; email: string }
const KEY = "stone-rail.session";
export interface Auth {
  email(): string | null;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<"signed_in" | "confirm_email">;
  signOut(): Promise<void>;
  token(): Promise<string>;
}
export function supabaseAuth(url: string, anonKey: string, onSignedOut: () => void): Auth {
  const read = (): Session | null => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Session | null; } catch { return null; } };
  let memory = read();
  const save = (s: Session | null) => { memory = s; try { if (s) sessionStorage.setItem(KEY, JSON.stringify(s)); else sessionStorage.removeItem(KEY); } catch { /* storage blocked: memory only */ } };
  let refreshing: Promise<void> | null = null;
  async function post(path: string, body: object, bearer?: string) {
    const res = await fetch(`${url}/auth/v1/${path}`, { method: "POST", headers: { apikey: anonKey, "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new Error(String(data.error_description ?? data.msg ?? "Authentication failed"));
    return data;
  }
  const accept = (d: Record<string, unknown>, email: string) =>
    save({ access_token: String(d.access_token), refresh_token: String(d.refresh_token), expires_at: Date.now() + Number(d.expires_in ?? 3600) * 1000, email });
  const clear = () => { save(null); onSignedOut(); };
  return {
    email: () => memory?.email ?? null,
    async signIn(email, password) { accept(await post("token?grant_type=password", { email, password }), email); },
    async signUp(email, password) {
      const d = await post("signup", { email, password });
      if (!d.access_token) return "confirm_email";
      accept(d, email); return "signed_in";
    },
    async signOut() { const s = memory; if (s) await post("logout", {}, s.access_token).catch(() => undefined); clear(); },
    async token() {
      if (!memory) { clear(); throw new Error("Sign in required"); }
      if (memory.expires_at - Date.now() < 60_000) {
        const s = memory;
        refreshing ??= post("token?grant_type=refresh_token", { refresh_token: s.refresh_token })
          .then((d) => accept(d, s.email)).catch(() => clear()).finally(() => { refreshing = null; });
        await refreshing;
      }
      if (!memory) throw new Error("Session expired. Sign in again.");
      return memory.access_token;
    },
  };
}
