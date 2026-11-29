import { useCallback, useEffect, useRef, useState } from "react";

export function useAsync<T>(load: () => Promise<T>, deps: readonly unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const seq = useRef(0);
  const run = useCallback(async () => {
    const n = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    try { const data = await load(); if (n === seq.current) setState({ data, loading: false }); }
    // drop old data on failure so another tenant's rows can never linger
    catch (e) { if (n === seq.current) setState({ error: (e as Error).message, loading: false }); }
  }, deps);
  useEffect(() => { void run(); return () => { seq.current++; }; }, [run]);
  return { ...state, reload: run };
}

export function navigate(path: string) { history.pushState(null, "", path); dispatchEvent(new PopStateEvent("popstate")); scrollTo(0, 0); }
export function usePath(): string {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => { const on = () => setPath(location.pathname); addEventListener("popstate", on); return () => removeEventListener("popstate", on); }, []);
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}
