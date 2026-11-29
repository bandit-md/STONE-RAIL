import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

export const PAGES = ["", "agents", "intelligence", "simulations", "approvals", "audit", "settings", "architecture"];
export const launch = () => chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
/** A page that records script errors, CSP violations and failed requests. */
export async function open(browser: Browser, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/status of (400|401|403|409)/.test(m.text())) errors.push(m.text()); });
  return { page, errors, close: () => context.close() };
}
export const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Console" }).getByRole("link", { name, exact: true }).click();
export const status = (page: Page, text: string | RegExp) => page.locator('[aria-live="polite"]').getByText(text).waitFor();
export async function assertNoOverflow(page: Page, label: string) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(extra <= 1, `${label} overflows horizontally by ${extra}px`);
}
/** Every control needs an accessible name. */
export async function assertNamed(page: Page, label: string) {
  const unnamed = await page.evaluate(() => [...document.querySelectorAll("input,select,textarea,button,a")].filter((e) => {
    const el = e as HTMLInputElement;
    return el.offsetParent !== null && !(el.getAttribute("aria-label") || el.labels?.length || el.textContent?.trim());
  }).map((e) => e.outerHTML.slice(0, 120)));
  assert.deepEqual(unnamed, [], `${label}: controls without a name`);
}
export async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  mkdirSync(process.env.SHOTS, { recursive: true });
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
}
