import { auditedShot } from "./state-audit.mjs";
// Repair helper walk-through (M4 item 4). Timed: under 60 s. Draft only: the app never sends anything.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/repair-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"] });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const posts = [];
page.on("request", (r) => { if (r.method() === "POST") posts.push(r.url()); });
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/repair-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(400);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const body = () => page.locator("body").innerText();

const t0 = Date.now();
await page.goto(BASE + "/#repair/snap");
await page.getByRole("heading", { name: "Repair it." }).waitFor();
await settle();
check("snapped is picked first", (await page.getByRole("radio", { name: "I snapped" }).getAttribute("aria-checked")) === "true");
await page.getByRole("radio", { name: "I yelled" }).click();
check("one pick at a time", (await page.getByRole("radio", { name: "I snapped" }).getAttribute("aria-checked")) === "false");
check("no sideways scroll on step 1", !(await overflow()));
await shot("what");
await page.getByRole("button", { name: "Draft it" }).click();

await page.getByRole("heading", { name: /Pick one/ }).waitFor();
await settle();
const lines = await page.locator("[data-line]").allInnerTexts();
check("three lines that own it", lines.length === 3 && lines.every((l) => /^I raised my voice at you/.test(l)), JSON.stringify(lines));
check("no but, no blame", lines.every((l) => !/\bbut\b|if you/i.test(l)));
check("says the app never sends", /never sends anything/.test(await body()));
await page.locator("[data-line='1']").click();
check("picking a line fills the box", (await page.getByRole("textbox", { name: "Your repair line" }).inputValue()) === lines[1]);
check("no sideways scroll on step 2", !(await overflow()));
await shot("pick");
await page.getByRole("button", { name: "Copy it, I will send it" }).click();
await page.getByRole("heading", { name: "Copied." }).waitFor();
const seconds = (Date.now() - t0) / 1000;
check("under 60 seconds", seconds < 60, `${seconds}s`);
check("the line is on the clipboard", (await page.evaluate(() => navigator.clipboard.readText())) === lines[1]);
await settle();
check("only the app's own API was called", posts.every((u) => u.startsWith(BASE + "/api/repair")), posts.join(" "));
await shot("done");

// Reopen Repair before a slow Home response. The late response must not replace Repair.
const homeRequest = page.waitForRequest("**/api/onboarding");
const homeResponse = page.waitForResponse("**/api/onboarding");
let release;
const pending = new Promise((resolve) => { release = resolve; });
await page.route("**/api/onboarding", async (route) => {
  await pending;
  await route.continue();
}, { times: 1 });
await page.evaluate(() => { location.hash = ""; });
await homeRequest;
await page.goto(BASE + "/#repair");
const reopened = page.getByRole("heading", { name: "Repair it." });
await reopened.waitFor();
release();
await homeResponse;
await settle();
check("a late Home response does not replace Repair", await reopened.isVisible());
await page.getByRole("textbox", { name: "What happened (optional)" }).fill("I want to hurt him");
await page.getByRole("button", { name: "Draft it" }).click();
await page.getByText(/988/).first().waitFor();
check("crisis words show 988 care", true);

await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log(`repair: all passed (${Math.round(seconds)} s)`);
