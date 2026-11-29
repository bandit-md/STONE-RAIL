import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Browser } from "playwright";
import { demoStack } from "../support/stack";
import { assertNamed, assertNoOverflow, launch, nav, open, PAGES, shot, status } from "./browser";

let stack: Awaited<ReturnType<typeof demoStack>>, browser: Browser;
before(async () => { stack = await demoStack(); browser = await launch(); });
after(async () => { await browser?.close(); stack?.stop(); });

describe("demo", () => {
  it("runs the whole workflow without any network traffic beyond static files", async () => {
    const { page, errors, close } = await open(browser);
    const external: string[] = [];
    page.on("request", (r) => { if (!r.url().startsWith(stack.url) && !r.url().startsWith("data:")) external.push(r.url()); });
    await page.goto(stack.url);
    await page.getByRole("heading", { name: /Isolated by design/ }).waitFor();
    await shot(page, "landing");
    await page.getByRole("link", { name: "Open the demo" }).click();
    assert.equal(await page.getByTestId("environment").innerText(), "DEMO");
    await page.getByText(/Synthetic data\. No RPC/).waitFor();
    await page.getByTestId("metric-approvals").waitFor();
    assert.equal(await page.getByTestId("metric-agents").innerText(), "2 / 4");
    await shot(page, "overview");

    await nav(page, "Simulations");
    await page.getByRole("button", { name: "Sample transfer" }).click();
    await page.getByRole("button", { name: "Run simulation" }).click();
    await status(page, /Simulation recorded/);
    await page.getByRole("button", { name: "Request approval" }).click();
    await status(page, "Approval requested.");
    await shot(page, "simulations");
    await nav(page, "Approvals");
    await page.getByText("owner approval required").waitFor();
    await page.getByTestId("role").selectOption("admin");
    await page.getByText("role: admin").waitFor();
    assert.ok(await page.getByRole("button", { name: "Approve" }).isDisabled(), "admin cannot approve above the owner threshold");
    await page.getByTestId("role").selectOption("owner");
    await page.getByText("role: owner").waitFor();
    await shot(page, "approvals");
    await page.getByRole("button", { name: "Approve" }).click();
    await status(page, /Nothing was executed/);
    assert.equal(await page.getByRole("button", { name: "Approve" }).count(), 0, "single use");

    await nav(page, "Agents");
    await page.getByRole("button", { name: "Register agent" }).click();
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").count(), 0);
    await page.getByRole("button", { name: "Register agent" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("<img src=x onerror=alert(1)>");
    await page.getByRole("button", { name: "Create agent" }).click();
    await status(page, /registered as a draft/);
    assert.equal(await page.locator("img").count(), 0, "input is rendered as text");

    await page.getByRole("button", { name: "Edit" }).first().click();
    await page.getByRole("dialog").getByLabel("Name").fill("Sentinel Prime");
    await page.getByRole("button", { name: "Save changes" }).click();
    await status(page, "Agent updated.");

    await nav(page, "Settings");
    await page.getByLabel("Display name").fill("Northstar Research");
    await page.getByRole("button", { name: "Rename" }).click();
    await status(page, "Workspace renamed.");
    await page.getByTestId("workspace").locator("option", { hasText: "Northstar Research" }).waitFor({ state: "attached" });
    await page.getByLabel("Token label").fill("e2e");
    await page.getByRole("button", { name: "Issue token" }).click();
    const secret = await page.getByTestId("token-secret").innerText();
    assert.match(secret, /^sr_demo_/);
    await shot(page, "settings");
    await page.getByRole("button", { name: "I have saved it" }).click();
    await nav(page, "Audit"); await nav(page, "Settings");
    assert.ok(!(await page.content()).includes(secret), "token never shown again");
    await page.getByRole("button", { name: "Revoke", exact: true }).click();
    await status(page, "Token revoked.");

    await nav(page, "Intelligence");
    await page.getByLabel("Risk band").selectOption("high");
    assert.equal(await page.locator("tbody tr").count(), 1);
    await page.getByRole("button", { name: "Explain" }).click();
    await page.getByRole("dialog").getByText("Observed facts").waitFor();
    await shot(page, "intelligence");
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByLabel("Status").selectOption("dismissed");
    await page.getByText("No opportunities match these filters.").waitFor();

    await nav(page, "Audit");
    await page.getByLabel("Search action").fill("approval.approved");
    await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 1);
    assert.deepEqual(external, []); assert.deepEqual(errors, []);
    await close();
  });

  it("switches workspace with no cross-tenant leakage on any page", async () => {
    const { page, errors, close } = await open(browser);
    await page.goto(`${stack.url}/app`);
    await page.getByTestId("workspace").selectOption({ label: "Orbit Capital" });
    for (const name of ["Overview", "Agents", "Intelligence", "Simulations", "Approvals", "Audit", "Settings"]) {
      await nav(page, name);
      await page.locator('main[aria-busy="false"] .card').first().waitFor();
      const text = await page.locator("main").innerText();
      for (const other of ["Sentinel", "Quanta", "northstar", "Vertex Worker"]) assert.ok(!text.includes(other), `${name} leaks ${other}`);
    }
    assert.deepEqual(errors, []); await close();
  });

  it("is read-only for viewers", async () => {
    const { page, close } = await open(browser);
    await page.goto(`${stack.url}/app/agents`);
    await page.getByTestId("role").selectOption("viewer");
    await page.getByText("role: viewer").waitFor();
    for (const b of await page.getByRole("button", { name: /^(Register agent|Pause|Activate|Revoke)$/ }).all()) assert.ok(await b.isDisabled());
    await nav(page, "Simulations"); await page.getByText("Your role cannot run simulations.").waitFor();
    await nav(page, "Settings"); await page.getByText("Only an owner or admin can view or issue tokens.").waitFor();
    await close();
  });

  for (const [label, viewport] of [["mobile", { width: 360, height: 780 }], ["tablet", { width: 768, height: 900 }], ["desktop", { width: 1440, height: 900 }]] as const)
    it(`every route fits and is labelled on ${label}`, async () => {
      const { page, errors, close } = await open(browser, viewport);
      for (const path of ["/", ...PAGES.map((p) => `/app/${p}`), "/nowhere", "/app/nowhere"]) {
        await page.goto(stack.url + path);
        await page.locator('main:not([aria-busy="true"])').first().waitFor();
        await assertNoOverflow(page, path); await assertNamed(page, path);
        if (label === "mobile" && ["/", "/app/", "/app/agents", "/app/settings"].includes(path)) await shot(page, `mobile${path.replaceAll("/", "-")}`);
      }
      await page.getByText("That console page does not exist.").waitFor();
      assert.deepEqual(errors, []); await close();
    });
});
