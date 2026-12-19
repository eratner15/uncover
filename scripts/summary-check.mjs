import { auditedShot } from "./state-audit.mjs";
// Clinician summary walk-through (M4 item 10). Patterns only; nothing he wrote; printable on one page.
// Run after the earlier walk-throughs (as in npm run gates), so the period has some data.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/summary-check.mjs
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
const requests = [];
page.on("request", (r) => requests.push(`${r.method()} ${r.url()}`));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/summary-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const body = () => page.locator("body").innerText();

// From Settings.
await page.goto(BASE + "/settings");
await page.getByRole("link", { name: "Open the clinician summary" }).click();
await page.getByRole("heading", { name: "Patterns for a clinician" }).waitFor();
await page.waitForTimeout(400);
check("opens from Settings", (await page.evaluate(() => location.hash)) === "#summary/settings");
const text = await body();
for (const t of ["Anger: snaps and catches", "Sleep, mood and load", "CBT and DBT skills"]) check(`section: ${t}`, text.includes(t));
check("says it is not a diagnosis", /Not a diagnosis/.test(text));
check("says the app sends it nowhere", /The app sends it nowhere/.test(text));
check("no score, percent or streak", !/%|score|streak|points|badge/i.test(text));
// Words typed in the earlier walk-throughs must not show up (facts, thought, rsd, chain).
for (const w of ["Sam did not answer", "let me go", "Dana", "deck", "always on my phone", "Face got hot"]) check(`no raw words: "${w}"`, !text.includes(w));
check("no sideways scroll", !(await overflow()));
await shot("30");

await page.getByRole("radio", { name: "Last 90 days" }).click();
await page.getByRole("radio", { name: "Last 90 days", checked: true }).waitFor();
check("90 days loads", requests.some((r) => r.includes("/api/summary?days=90")));

// Print view: the page alone, no buttons or header.
await page.emulateMedia({ media: "print" });
check("print hides the buttons", !(await page.getByRole("button", { name: "Print or save as PDF" }).isVisible()));
check("print keeps the patterns", await page.getByText("Anger: snaps and catches").isVisible());
await auditedShot(page, { path: `${OUT}/summary-print.png`, fullPage: true });
await page.emulateMedia({ media: "screen" });
check("only reads (no writes)", !requests.some((r) => r.startsWith("POST") && r.includes("/api/summary")));

// From the weekly review step 1 (if the week is still open, the link is there).
await page.goto(BASE + "/?fresh=1#review");
const link = page.getByRole("button", { name: "One-page summary for a clinician" });
if (await link.isVisible({ timeout: 5000 }).catch(() => false)) {
  await link.click();
  await page.getByRole("heading", { name: "Patterns for a clinician" }).waitFor();
  check("opens from the weekly review", true);
}

await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("summary: all passed");
