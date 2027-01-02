import { auditedShot } from "./state-audit.mjs";
// Monthly retro walk-through (M5 item 4). Real API; local dev has no key, so "Get a deeper read" gives the plain read
// with a notice. Home's card is checked with a mocked "due". Run after the earlier walk-throughs (as in npm run gates).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/retro-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", serviceWorkers: "block" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/retro-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const body = () => page.locator("body").innerText();

await page.route("**/api/retro/due", (r) => r.fulfill({ json: { due: true, month: "2026-11" } }));
await page.goto(BASE + "/?fresh=1");
await page.getByText("Today's one thing").waitFor();
await page.waitForTimeout(500);
const card = page.getByRole("button", { name: /Your month in review/ });
await card.waitFor();
check("Home shows the card when due", await card.isVisible());
await page.unroute("**/api/retro/due");

await page.goto(BASE + "/#uncover");
await page.getByRole("button", { name: /Monthly retro/ }).click();
const api = await page.evaluate(() => fetch("/api/retro").then((r) => r.json()));
await page.getByRole("heading", { level: 1 }).waitFor();
await page.waitForTimeout(400);
check("opens from Uncover", (await page.evaluate(() => location.hash)) === "#retro/uncover");
check("names the month", (await page.getByRole("heading", { level: 1 }).innerText()).length > 4);
check("table has 4 months", (await page.locator("table thead th").count()) === 5);
check("three sections", /What compounds[\s\S]*What leveled off[\s\S]*What to remove/i.test(await body()));
check("one change", /One change for next month/i.test(await body()), api.plain.one_change?.text);
check("says removing is progress", /Removing a feature counts as progress/.test(await body()));
check("every guess says I think", [...api.plain.compounds, ...api.plain.plateaued, ...api.plain.remove].every((l) => l.startsWith("I think ")));
check("no streak words", !/streak|in a row|points|badge/i.test(await body()));
check("no sideways scroll", !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
await shot("month");
await page.getByRole("button", { name: "Get a deeper read" }).click();
await page.getByText("The coach needs the Claude API key. Here is a plain read.").waitFor();
check("no key: plain read with a notice", true);
await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("retro: all passed");
