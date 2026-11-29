import { redactLogs } from "@stone-rail/shared";
import { createRpc, type RpcOptions } from "./rpc";
import { inspectUnsigned } from "./transaction";

export interface SimResult { adapter: "fixture" | "rpc"; status: "passed" | "failed"; units_consumed: number | null; slot: number | null; error_class: string | null; logs_redacted: string[] }
export interface Simulator { simulate(transaction: string): Promise<SimResult> }

export function classifyError(err: unknown): string {
  const s = typeof err === "string" ? err : JSON.stringify(err);
  if (/InsufficientFunds/i.test(s)) return "insufficient_funds";
  if (/BlockhashNotFound/i.test(s)) return "stale_blockhash";
  if (/ComputationalBudgetExceeded|ComputeBudgetExceeded/i.test(s)) return "compute_exceeded";
  if (/AccountNotFound/i.test(s)) return "account_not_found";
  if (/Custom/i.test(s)) return "program_custom_error";
  if (/InstructionError/i.test(s)) return "instruction_error";
  return "transaction_error";
}

/** Deterministic local adapter: validates the transaction, never touches a network. */
export const fixtureSimulator: Simulator = {
  async simulate(transaction) {
    const t = inspectUnsigned(transaction);
    const failed = t.systemLamportsOut > 1_000_000_000_000n;
    return {
      adapter: "fixture", status: failed ? "failed" : "passed", units_consumed: 150 + t.programIds.length * 450, slot: null,
      error_class: failed ? "insufficient_funds" : null,
      logs_redacted: [...t.programIds.flatMap((p) => [`Program ${p} invoke [1]`, `Program ${p} ${failed ? "failed" : "success"}`]), "FIXTURE RESULT: no RPC call, no signature, no broadcast"],
    };
  },
};

export function rpcSimulator(options: RpcOptions): Simulator {
  const rpc = createRpc(options);
  return {
    async simulate(transaction) {
      inspectUnsigned(transaction);
      const r = await rpc<{ context: { slot: number }; value: { err: unknown; logs: string[] | null; unitsConsumed?: number } }>(
        "simulateTransaction", [transaction, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" }]);
      return { adapter: "rpc", status: r.value.err ? "failed" : "passed", units_consumed: r.value.unitsConsumed ?? null, slot: r.context.slot,
        error_class: r.value.err ? classifyError(r.value.err) : null, logs_redacted: redactLogs(r.value.logs ?? []) };
    },
  };
}
