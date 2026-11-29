/** Browser -> static app -> Worker over HTTP -> fake Supabase -> real Postgres. */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import type { Browser, Page } from "playwright";
import { liveStack } from "../support/stack";
import { launch, nav, open, shot, status } from "./browser";

let stack: Awaited<ReturnType<typeof liveStack>>, browser: Browser;
before(async () => { stack = await liveStack(); browser = await launch(); });
after(async () => { await browser?.close(); stack?.stop(); });
const PASSWORD = "correct-horse-battery";
async function signIn(page: Page, email: string) {
  await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

it("works end to end for a signed-in owner and an invited viewer", async () => {
  stack.sb.register("owner@e.test", PASSWORD); stack.sb.register("viewer@e.test", PASSWORD);
  const { page, errors, close } = await open(browser);
  await page.goto(`${stack.url}/app`);
  assert.equal(await page.getByTestId("environment").innerText(), "DEV");
  await page.getByLabel("Email").fill("owner@e.test"); await page.getByLabel("Password").fill("wrong-password-here");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Invalid login credentials").waitFor();
  await signIn(page, "owner@e.test");
  await page.getByLabel("Workspace name").fill("Live Labs"); await page.getByLabel("Slug").fill("live-labs");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.getByText("No agents yet.", { exact: false }).waitFor();

  await nav(page, "Agents");
  await page.getByRole("button", { name: "Register agent" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Runner");
  await dialog.getByLabel("simulate:run").check();
  await page.getByRole("button", { name: "Create agent" }).click();
  await status(page, /registered as a draft/);
  await page.getByRole("button", { name: "Activate" }).click();
  await status(page, "Runner activated.");
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("dialog").getByLabel("Purpose").fill("edited live");
  await page.getByRole("button", { name: "Save changes" }).click();
  await status(page, "Agent updated.");

  await nav(page, "Settings");
  await page.getByLabel("Display name").fill("Live Labs Two");
  await page.getByRole("button", { name: "Rename" }).click();
  await status(page, "Workspace renamed.");
  await page.getByLabel("request_approval").check();
  await page.getByRole("button", { name: "Use sample programs" }).click();
  await page.getByLabel("Exposure ceiling (lamports)").fill("1000000000");
  await page.getByLabel("Owner approval above (lamports)").fill("1000000000");
  await page.getByRole("button", { name: "Save policy" }).click();
  await status(page, /Policy saved/);
  await page.getByText("version 2").waitFor();
  await page.getByLabel("Token label").fill("ci");
  await page.getByRole("button", { name: "Issue token" }).click();
  assert.match(await page.getByTestId("token-secret").innerText(), /^sr_agt_[0-9a-f]{64}$/);
  await page.getByLabel("Invite email").fill("viewer@e.test");
  await page.getByRole("button", { name: "Create invite" }).click();
  const code = await page.getByTestId("invite-code").innerText();

  await nav(page, "Simulations");
  await page.getByRole("button", { name: "Sample transfer" }).click();
  await page.getByRole("button", { name: "Run simulation" }).click();
  await status(page, /Simulation recorded/);
  await page.getByRole("button", { name: "Request approval" }).click();
  await status(page, "Approval requested.");
  await nav(page, "Approvals");
  await page.getByRole("button", { name: "Approve" }).click();
  await status(page, /Nothing was executed/);
  await nav(page, "Audit");
  await page.getByText("approval.approved").waitFor();
  await shot(page, "live-audit");
  await page.reload();
  await page.getByText("approval.approved").waitFor(); // session and data survive reload
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.length + localStorage.length), 0);

  await signIn(page, "viewer@e.test");
  await page.getByLabel("Invite code").fill(code);
  await page.getByRole("button", { name: "Accept invite" }).click();
  await page.getByText("role: viewer").waitFor();
  await nav(page, "Agents");
  assert.ok(await page.getByRole("button", { name: "Register agent" }).isDisabled());
  // the public demo stays synthetic in a connected build
  await page.goto(`${stack.url}/demo`);
  assert.equal(await page.getByTestId("environment").innerText(), "DEMO");
  await page.getByText("Sentinel").first().waitFor();
  assert.deepEqual(errors.filter((e) => !/400 \(Bad Request\)/.test(e)), []);
  await close();
});
