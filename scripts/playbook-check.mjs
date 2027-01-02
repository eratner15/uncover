import { auditedShot, auditBoth } from "./state-audit.mjs";
// Playbook walk-through (M3 item 5): Uncover > Your playbook > add a rule > it worked again > graduate > drop.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/playbook-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/playbook-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const body = () => page.locator("body").innerText();
const RULE = "When the Wrap up ping comes, I stand up.";

await page.goto(BASE + "/#uncover");
await page.getByRole("heading", { name: "Build path" }).waitFor();
await page.getByRole("button", { name: /Your playbook/ }).click();
await page.getByRole("heading", { name: "Your playbook" }).waitFor();
const start = await page.evaluate(() => fetch("/api/playbook").then((r) => r.json()));
if (!start.groups.length) check("empty playbook explains itself", /A kept weekly experiment becomes one/.test(await body()));
await page.getByText("Add a rule by hand").click();
await page.getByRole("textbox", { name: "Rule" }).last().fill(RULE);
await page.getByRole("combobox", { name: "Category" }).last().selectOption("Transitions");
await auditBoth(page, "playbook-add");
await page.getByRole("button", { name: "Add a rule" }).last().click();
await page.getByText(RULE).waitFor();
check("rule shows under its category", /TRANSITIONS/i.test(await body()) && /Not tested yet/.test(await body()));
await page.getByRole("button", { name: "It worked again" }).first().click();
await page.getByText("Worked 1 time so far.").waitFor({ timeout: 3000 }).then(() => check("it worked again counts once", true)).catch(() => check("it worked again counts once", false));
check("no sideways scroll", !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
check("no em dashes, no streak words", !(await body()).includes("—") && !/streak|in a row|points|badge/i.test(await body()));
await shot("list");
await page.getByRole("button", { name: "Graduate" }).first().click();
await page.getByText(/Graduated\. Automatic now/).waitFor({ timeout: 3000 }).then(() => check("graduate marks it automatic", true)).catch(() => check("graduate marks it automatic", false));
await page.getByRole("button", { name: "Drop" }).first().click();
await page.getByText(/Dropping what does not help is progress/).waitFor({ timeout: 3000 }).then(() => check("drop is framed as progress", true)).catch(() => check("drop is framed as progress", false));
const end = await page.evaluate(() => fetch("/api/playbook").then((r) => r.json()));
check("dropped rule is gone", !JSON.stringify(end.groups).includes(RULE));
check("no console errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `FAILED ${failed}` : "all passed");
if (failed) process.exitCode = 1;
