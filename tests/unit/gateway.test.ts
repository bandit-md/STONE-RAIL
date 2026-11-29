import { agentTokenHash, RateLimiter, secretEquals } from "@stone-rail/agent-gateway";
import assert from "node:assert/strict";
import { it } from "node:test";

it("hashes only well-formed agent tokens", async () => {
  assert.match((await agentTokenHash(`Bearer sr_agt_${"a".repeat(64)}`))!, /^[0-9a-f]{64}$/);
  for (const v of [null, "", "Bearer x", `sr_agt_${"a".repeat(64)}`, `Bearer sr_demo_${"a".repeat(64)}`]) assert.equal(await agentTokenHash(v), null);
});
it("compares secrets", async () => { assert.ok(await secretEquals("a", "a")); assert.ok(!(await secretEquals("a", "b"))); });
it("limits per key and resets after the window", () => {
  const l = new RateLimiter(2, 1000, 2);
  assert.deepEqual([l.allow("a", 0), l.allow("a", 1), l.allow("a", 2), l.allow("b", 2), l.allow("a", 1000)], [true, true, false, true, true]);
});
