import { auditedShot } from "./state-audit.mjs";
// Clinician summary export and ASRS screener walk-through (M5 item 5). Real API. Local dev has no ENCRYPTION_KEY, so
// the screener result shows once and is not stored. Run after the earlier walk-throughs (as in npm run gates).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/asrs-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/asrs-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const body = () => page.locator("body").innerText();
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

await page.goto(BASE + "/#summary/uncover");
await page.getByRole("heading", { name: "Patterns for a clinician" }).waitFor();
const link = page.getByRole("link", { name: "Download as a text file" });
await link.waitFor();
const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
check("downloads a text file", /^uncover-clinician-summary-\d{4}-\d{2}-\d{2}\.txt$/.test(dl.suggestedFilename()), dl.suggestedFilename());
const text = await (await fetch(BASE + "/api/summary/export?days=30")).text();
check("the file has the page and the note", text.startsWith("Patterns for a clinician\n") && /Not a diagnosis\./.test(text));
await page.getByRole("radio", { name: "Last 90 days" }).click();
await page.waitForTimeout(400);
check("the download follows the period", (await page.getByRole("link", { name: "Download as a text file" }).getAttribute("href")) === "/api/summary/export?days=90");

await page.getByRole("button", { name: "Optional: take the 6-question ADHD screener" }).click();
await page.getByRole("heading", { name: "A 6-question ADHD screener" }).waitFor();
check("says screener, not a diagnosis", /Screener, not a diagnosis\./.test(await body()));
check("no sideways scroll", !(await overflow()));
await shot("intro");
await page.getByRole("button", { name: "Start" }).click();
const picks = ["Often", "Sometimes", "Very often", "Often", "Rarely", "Never"];
for (const [i, p] of picks.entries()) {
  await page.getByText(`Question ${i + 1} of 6`).waitFor();
  if (i === 0) await shot("question");
  await page.getByRole("button", { name: p, exact: true }).click();
}
await page.getByRole("heading", { name: "4 of 6" }).waitFor();
check("scores 4 of 6 in the marked range", true);
check("result says screener, not a diagnosis", /Screener, not a diagnosis\./.test(await body()));
check("names a clinician for a full evaluation", /licensed clinician/.test(await body()));
check("without a key: not saved, and says so", /Not saved: the app has no encryption key yet\./.test(await body()));
await shot("result");
await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("asrs: all passed");
