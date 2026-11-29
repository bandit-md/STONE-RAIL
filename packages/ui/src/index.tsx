import { useEffect, useId, useRef, type ReactNode } from "react";

export type Tone = "neutral" | "accent" | "ok" | "warn" | "danger";
export const Badge = ({ tone = "neutral", children }: { tone?: Tone; children?: ReactNode }) => <span className={`badge ${tone}`}>{children}</span>;
export const Card = ({ title, aside, children }: { title?: string; aside?: ReactNode; children?: ReactNode }) => (
  <section className="card">
    {title && <header className="card-head"><h2>{title}</h2>{aside}</header>}
    {children}
  </section>
);
export const Empty = ({ children }: { children?: ReactNode }) => <p className="empty">{children}</p>;
export const Alert = ({ tone = "danger", children }: { tone?: Tone; children?: ReactNode }) => (
  <div className={`alert ${tone}`} role={tone === "danger" ? "alert" : "status"}>{children}</div>
);
export function Button({ variant = "primary", type = "button", disabled, title, onClick, children }: { variant?: "primary" | "ghost" | "danger"; type?: "button" | "submit"; disabled?: boolean; title?: string; onClick?: () => void; children?: ReactNode }) {
  return <button className={`btn ${variant}`} type={type} disabled={disabled} title={title} onClick={onClick}>{children}</button>;
}
export const Field = ({ label, hint, children }: { label: string; hint?: string; children?: ReactNode }) => (
  <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
);
export function Table({ label, head, rows, empty }: { label: string; head: string[]; rows: { key: string | number; cells: ReactNode[] }[]; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label={label}>
      <table>
        <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key}>{r.cells.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
/** Native modal dialog: focus trapping and Escape handling come from the browser. */
export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children?: ReactNode }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const id = useId();
  useEffect(() => { if (ref.current && !ref.current.open) ref.current.showModal(); }, []);
  return (
    <dialog className="drawer" ref={ref} aria-labelledby={id} onClose={onClose}>
      <header className="card-head"><h2 id={id}>{title}</h2><Button variant="ghost" onClick={onClose}>Close</Button></header>
      {children}
    </dialog>
  );
}
