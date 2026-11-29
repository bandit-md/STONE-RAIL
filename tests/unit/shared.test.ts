import { can, canonical, intentHash, redactLogs, schemas, scoreOpportunity, sha256Hex, SYNTHETIC_SIGNALS, WEIGHTS } from "@stone-rail/shared";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

describe("hashing", () => {
  it("is key-order independent", () => assert.equal(canonical({ b: [1, { d: 2, c: 3 }], a: null }), '{"a":null,"b":[1,{"c":3,"d":2}]}'));
  it("rejects non-finite numbers", () => assert.throws(() => canonical({ a: NaN })));
  it("matches a known SHA-256 vector", async () => assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
  it("changes with any intent field, workspace or agent", async () => {
    const i = { action: "a", cluster: "devnet", transaction: "AQ==", notional_lamports: 1 };
    const all = await Promise.all([intentHash("w", "g", i), intentHash("x", "g", i), intentHash("w", "h", i), ...Object.entries({ action: "b", cluster: "testnet", transaction: "Ag==", notional_lamports: 2 }).map(([k, v]) => intentHash("w", "g", { ...i, [k]: v }))]);
    assert.equal(new Set(all).size, all.length);
  });
});
describe("scoring", () => {
  it("is deterministic, bounded and explained", () => {
    for (const s of SYNTHETIC_SIGNALS) {
      const a = scoreOpportunity(s.features);
      assert.deepEqual(a, scoreOpportunity(s.features));
      assert.ok(a.score >= 0 && a.score <= 100 && a.confidence >= 0 && a.confidence <= 1);
      assert.equal(a.score, Math.round(a.breakdown.reduce((n, b) => n + b.points, 0)));
    }
    assert.equal(Object.values(WEIGHTS).reduce((a, b) => a + b, 0).toFixed(2), "1.00");
  });
  it("rates thin, stale and heavy signals as higher risk", () => {
    assert.equal(scoreOpportunity(SYNTHETIC_SIGNALS[0]!.features).risk, "low");
    assert.equal(scoreOpportunity(SYNTHETIC_SIGNALS[2]!.features).risk, "high");
  });
});
describe("redaction and schemas", () => {
  it("masks tokens, URLs and long blobs but keeps program ids", () => {
    const [a, b] = redactLogs([`x ${"A".repeat(90)} https://rpc.example/?key=1 sr_agt_abc123`, "Program MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr success"]);
    assert.equal(a, "x [redacted] [url] [token]"); assert.match(b!, /MemoSq4g/);
    assert.equal(redactLogs(Array(60).fill("l")).length, 41);
  });
  it("rejects unknown fields and unsafe values", () => {
    assert.ok(!schemas.createWorkspace.safeParse({ name: "ok", slug: "okay", role: "owner" }).success);
    assert.ok(!schemas.createInvite.safeParse({ email: "a@b.co", role: "owner" }).success);
    assert.ok(!schemas.intent.safeParse({ action: "a", cluster: "devnet", transaction: "AQ==", notional_lamports: -1 }).success);
  });
  it("mirrors the role matrix", () => {
    assert.ok(!can("viewer", "simulation.run")); assert.ok(!can("operator", "approval.decide")); assert.ok(!can("operator", "member.manage")); assert.ok(can("admin", "approval.decide"));
  });
});
