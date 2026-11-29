import { can, type Agent, type Permission, type Snapshot } from "@stone-rail/shared";
import type { ReactNode } from "react";
import type { Tone } from "@stone-rail/ui";
import type { DataSource } from "./data/source";
import { navigate } from "./hooks";

export interface PageProps {
  source: DataSource; snap: Snapshot; ws: string; base: string;
  /** Runs a mutation, shows its outcome and reloads. Resolves false when it failed. */
  act: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
  busy: boolean;
}
export const allowed = (snap: Snapshot, p: Permission) => can(snap.workspace.role, p);
export const agentName = (agents: Agent[], id: string) => agents.find((a) => a.id === id)?.name ?? "Unknown agent";
export const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "medium" }) : "Never");
export const short = (s: string) => `${s.slice(0, 8)}…${s.slice(-6)}`;
export const toneOf = (s: string): Tone =>
  ["active", "passed", "approved", "success", "low", "open"].includes(s) ? "ok"
  : ["paused", "pending", "medium", "draft", "denied"].includes(s) ? "warn"
  : ["revoked", "failed", "rejected", "high", "error", "failure"].includes(s) ? "danger" : "neutral";

export function Link({ to, className, current, children }: { to: string; className?: string; current?: boolean; children?: ReactNode }) {
  return <a href={to} className={className} aria-current={current ? "page" : undefined}
    onClick={(e) => { if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); navigate(to); } }}>{children}</a>;
}
