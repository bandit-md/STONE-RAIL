import { base58Decode, base58Encode, buildSampleTransaction, createRpc, fixtureSimulator, fromBase64, inspectUnsigned, MEMO_PROGRAM, RpcError, rpcSimulator, SYSTEM_PROGRAM, toBase64, TransactionError } from "@stone-rail/chain-adapter";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

describe("base58", () => {
  it("round-trips and keeps leading zeros", () => {
    assert.equal(base58Encode(new Uint8Array(32)), SYSTEM_PROGRAM);
    for (const id of [MEMO_PROGRAM, SYSTEM_PROGRAM, "ComputeBudget111111111111111111111111111111"]) { assert.equal(base58Decode(id).length, 32); assert.equal(base58Encode(base58Decode(id)), id); }
    assert.equal(base58Encode(new TextEncoder().encode("Hello World!")), "2NEpo7TZRRrLZSi2U");
  });
});
describe("transaction inspection", () => {
  const bytes = () => fromBase64(buildSampleTransaction({ lamports: 5000 }));
  it("reads programs and system transfers", () => assert.deepEqual(inspectUnsigned(buildSampleTransaction({ lamports: 5000 })), { version: "legacy", programIds: [SYSTEM_PROGRAM], systemLamportsOut: 5000n, signatureSlots: 1 }));
  it("accepts v0 messages", () => {
    const b = [...bytes()]; b.splice(65, 0, 0x80); b.push(0);
    assert.equal(inspectUnsigned(toBase64(Uint8Array.from(b))).version, 0);
  });
  it("refuses signed transactions", () => { const b = bytes(); b[5] = 1; assert.throws(() => inspectUnsigned(toBase64(b)), /signed/); });
  it("refuses unknown system instructions", () => { const b = bytes(); b[b.length - 12] = 99; assert.throws(() => inspectUnsigned(toBase64(b)), /unsupported/); });
  it("refuses truncated, padded and garbage input", () => {
    const b = bytes();
    for (let n = 0; n < b.length; n++) assert.throws(() => inspectUnsigned(toBase64(b.subarray(0, n))), TransactionError, `length ${n}`);
    assert.throws(() => inspectUnsigned(toBase64(Uint8Array.from([...b, 0]))), /trailing/);
    assert.throws(() => inspectUnsigned("!!!"), TransactionError);
    assert.throws(() => inspectUnsigned(toBase64(new Uint8Array(1300))), /1232/);
  });
});
describe("read-only RPC", () => {
  const ok = (result: unknown) => new Response(JSON.stringify({ result }));
  it("refuses to broadcast without making a request", async () => {
    let calls = 0; const rpc = createRpc({ url: "http://x", fetch: async () => { calls++; return ok(1); } });
    for (const m of ["sendTransaction", "requestAirdrop"]) await assert.rejects(rpc(m as never), /not permitted/);
    assert.equal(calls, 0);
  });
  it("retries 429 and 5xx then succeeds", async () => {
    const replies = [new Response("", { status: 429 }), new Response("", { status: 503 }), ok(7)];
    assert.equal(await createRpc({ url: "http://x", backoffMs: 1, fetch: async () => replies.shift()! })("getSlot"), 7);
  });
  it("never leaks the RPC URL in errors", async () => {
    const rpc = createRpc({ url: "http://x/?api-key=SECRET", retries: 0, fetch: async () => { throw new Error("failed http://x/?api-key=SECRET"); } });
    await assert.rejects(rpc("getSlot"), (e: RpcError) => e.kind === "unavailable" && !e.message.includes("SECRET"));
  });
  it("simulates without signature verification and classifies failures", async () => {
    let sent: any;
    const s = rpcSimulator({ url: "http://x", fetch: async (_u, i) => { sent = JSON.parse(String(i!.body)); return ok({ context: { slot: 9 }, value: { err: { InstructionError: [0, { Custom: 1 }] }, logs: ["a"], unitsConsumed: 5 } }); } });
    const r = await s.simulate(buildSampleTransaction());
    assert.equal(sent.method, "simulateTransaction"); assert.equal(sent.params[1].sigVerify, false);
    assert.deepEqual([r.status, r.error_class, r.slot, r.units_consumed], ["failed", "program_custom_error", 9, 5]);
  });
  it("labels fixture results", async () => assert.match((await fixtureSimulator.simulate(buildSampleTransaction())).logs_redacted.at(-1)!, /no broadcast/));
});
