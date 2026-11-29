import { base58Decode, base58Encode } from "./base58";

export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export class TransactionError extends Error {}
export interface Inspected { version: "legacy" | 0; programIds: string[]; systemLamportsOut: bigint; signatureSlots: number }

class Reader {
  private i = 0;
  constructor(private readonly b: Uint8Array) {}
  get done() { return this.i === this.b.length; }
  peek() { const v = this.b[this.i]; if (v === undefined) throw new TransactionError("truncated transaction"); return v; }
  u8() { const v = this.peek(); this.i++; return v; }
  take(n: number) { if (this.i + n > this.b.length) throw new TransactionError("truncated transaction"); return this.b.subarray(this.i, (this.i += n)); }
  /** Solana compact-u16 */
  len() {
    let v = 0;
    for (let shift = 0; shift < 21; shift += 7) { const x = this.u8(); v |= (x & 0x7f) << shift; if (!(x & 0x80)) { if (v > 0xffff) break; return v; } }
    throw new TransactionError("invalid length prefix");
  }
}

export function fromBase64(s: string): Uint8Array {
  try { return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); } catch { throw new TransactionError("invalid base64"); }
}
export const toBase64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));

/** Parses a wire transaction and REFUSES anything carrying a signature. */
export function inspectUnsigned(base64: string): Inspected {
  const bytes = fromBase64(base64);
  if (bytes.length > 1232) throw new TransactionError("transaction exceeds 1232 bytes");
  const r = new Reader(bytes);
  const signatureSlots = r.len();
  for (let i = 0; i < signatureSlots; i++) if (r.take(64).some((x) => x !== 0)) throw new TransactionError("signed transactions are refused; submit an unsigned transaction");
  let version: "legacy" | 0 = "legacy";
  if (r.peek() & 0x80) { if ((r.u8() & 0x7f) !== 0) throw new TransactionError("unsupported message version"); version = 0; }
  const required = r.u8(); r.u8(); r.u8();
  if (required !== signatureSlots || required === 0) throw new TransactionError("signature count does not match message header");
  const keyCount = r.len();
  const keys: string[] = [];
  for (let i = 0; i < keyCount; i++) keys.push(base58Encode(r.take(32)));
  r.take(32);
  const programs = new Set<string>();
  let out = 0n;
  const count = r.len();
  for (let i = 0; i < count; i++) {
    const program = keys[r.u8()];
    if (!program) throw new TransactionError("program id must be a static account key");
    programs.add(program);
    r.take(r.len());
    const data = r.take(r.len());
    if (program === SYSTEM_PROGRAM) out += systemLamports(data);
  }
  if (version === 0) { const tables = r.len(); for (let i = 0; i < tables; i++) { r.take(32); r.take(r.len()); r.take(r.len()); } }
  if (!r.done) throw new TransactionError("unexpected trailing bytes");
  if (programs.size === 0) throw new TransactionError("transaction has no instructions");
  return { version, programIds: [...programs], systemLamportsOut: out, signatureSlots };
}

/** Lamports moved by System Program instructions. Unknown instructions fail closed. */
function systemLamports(d: Uint8Array): bigint {
  if (d.length < 4) throw new TransactionError("malformed system instruction");
  const view = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const kind = view.getUint32(0, true);
  const u64 = (at: number) => { if (d.length < at + 8) throw new TransactionError("malformed system instruction"); return view.getBigUint64(at, true); };
  switch (kind) {
    case 0: case 2: case 5: return u64(4); // create account, transfer, withdraw nonce
    case 3: { // createAccountWithSeed: base(32) + seed(u64 len + bytes) + lamports
      const len = u64(36); if (len > 32n) throw new TransactionError("malformed system instruction"); return u64(44 + Number(len));
    }
    case 11: return u64(4); // transferWithSeed
    case 1: case 4: case 8: case 9: case 10: return 0n; // assign, advance nonce, allocate
    default: throw new TransactionError("unsupported system instruction");
  }
}

/** Builds a harmless unsigned sample transaction (used by the demo and tests). */
export function buildSampleTransaction(opts: { lamports?: number; memo?: string } = {}): string {
  const zero = new Uint8Array(32);
  const fill = (n: number) => new Uint8Array(32).fill(n);
  const transfer = opts.lamports !== undefined;
  const program = base58Decode(transfer ? SYSTEM_PROGRAM : MEMO_PROGRAM);
  const keys = transfer ? [fill(7), fill(9), program] : [fill(7), program];
  let data: Uint8Array;
  if (transfer) {
    data = new Uint8Array(12);
    const v = new DataView(data.buffer); v.setUint32(0, 2, true); v.setBigUint64(4, BigInt(opts.lamports!), true);
  } else data = new TextEncoder().encode((opts.memo ?? "stone-rail sample").slice(0, 120));
  const accounts = transfer ? [0, 1] : [0];
  return toBase64(Uint8Array.from([1, ...new Uint8Array(64), 1, 0, 1, keys.length, ...keys.flatMap((k) => [...k]), ...zero,
    1, keys.length - 1, accounts.length, ...accounts, data.length, ...data]));
}
