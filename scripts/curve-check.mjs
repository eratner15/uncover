import { auditedShot } from "./state-audit.mjs";
// Compounding Curve walk-through (M5 item 1). Run after the earlier walk-throughs (as in npm run gates).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/curve-check.mjs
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
    await auditedShot(page, { path: `${OUT}/curve-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};

await page.goto(BASE + "/#uncover");
await page.getByRole("button", { name: /Compounding Curve/ }).click();
await page.getByRole("heading", { name: "It only goes up." }).waitFor();
await page.waitForTimeout(400);
const api = await page.evaluate(() => fetch("/api/curve").then((r) => r.json()));
const text = await page.locator("body").innerText();
check("opens from Uncover", (await page.evaluate(() => location.hash)) === "#curve/uncover");
check("the line in plain words", text.includes(api.line), api.line);
check("the chart names itself", (await page.getByRole("img", { name: /Compounding Curve/ }).count()) === 1);
check("never drops", api.points.every((p, i) => i === 0 || p.total >= api.points[i - 1].total));
check("five outcome tiles", api.kinds.length === 5 && api.kinds.every((k) => text.includes(k.label)));
check("no streak words", !/streak|in a row|points|badge/i.test(text));
check("no sideways scroll", !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
// Hover or focus shows the tooltip.
const hit = page.locator("svg rect[data-week]").last();
await hit.hover();
check("hover shows the week and total", /Week of .*: \d+/.test(await page.locator(".tip").innerText()));
await shot("dark-light");
await page.getByText("Show as a table").click();
check("table view has every week", (await page.locator("table tbody tr").count()) === api.points.length);
await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("curve: all passed");
