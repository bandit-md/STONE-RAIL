import { randomUUID } from "node:crypto";
import { lit, startDb, type Db, type Result } from "./pg";

export interface Person { id: string; email: string }
export function world() {
  const db: Db = startDb();
  const person = (name: string): Person => {
    const p = { id: randomUUID(), email: `${name}@example.test` };
    db.sql(`insert into auth.users values (${lit(p.id)}, ${lit(p.email)})`);
    return p;
  };
  const as = (p: Person, query: string) => db.as("authenticated", { sub: p.id, email: p.email }, query);
  const service = (query: string) => db.as("service_role", {}, query);
  return { db, person, as, service };
}
export type World = ReturnType<typeof world>;
export function value<T = any>(r: Result): T {
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return JSON.parse(r.out) as T;
}
export const arr = (a: string[]) => `array[${a.map(lit).join(",")}]::text[]`;
export { lit };
