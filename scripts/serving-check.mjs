import { auditedShot } from "./state-audit.mjs";
// "Is this still serving you?" walk-through (M5 item 3). Real API: keep, change and drop, then bring the dropped one
// back, so the database ends where it started (all rituals on). Home's card is checked with a mocked "due".
// Run after the earlier walk-throughs (as in npm run gates). Timed: well under 60 s.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/serving-check.mjs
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
    await auditedShot(page, { path: `${OUT}/serving-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const body = () => page.locator("body").innerText();
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const heading = (name) => page.getByRole("heading", { name }).waitFor();

// Home shows the card only when due (mocked here; local data is too new).
await page.route("**/api/rituals", (r) => r.request().method() === "GET" ? r.fulfill({ json: { due: true, active: [], dropped: [] } }) : r.fallback());
await page.goto(BASE + "/?fresh=1");
const card = page.getByRole("button", { name: /Is this still serving you\?/ });
await card.waitFor();
check("Home shows the card when due", await card.isVisible());
await page.unroute("**/api/rituals");

const before = await page.evaluate(() => fetch("/api/rituals").then((r) => r.json()));
check("all rituals on at the start", before.dropped.length === 0 && before.active.length >= 4, JSON.stringify(before.active.map((a) => a.key)));
const t0 = Date.now();
await page.goto(BASE + "/#serving/uncover");
await heading("Is this still serving you?");
check("says dropping is a good outcome", /Less app is success/.test(await body()));
await shot("intro");
await page.getByRole("button", { name: "Start" }).click();
const answers = { morning: "Keep it", evening: "Change it", evening_ping: "Drop it", transitions: "Keep it", skill: "Keep it" };
for (const [i, r] of before.active.entries()) {
  await heading(r.label);
  check(`${r.label}: one question, three answers`, (await page.getByRole("button", { name: /^(Keep it|Change it|Drop it)$/ }).count()) === 3);
  check(`${r.label}: shows use in plain words`, (await body()).includes(r.line));
  if (i === 0) { check("no sideways scroll", !(await overflow())); await shot("ask"); }
  await page.getByRole("button", { name: answers[r.key] }).click();
}
await heading("Less app.");
const seconds = (Date.now() - t0) / 1000;
check("dropping is celebrated", /You dropped Evening ping\. Less app is success\. The coach will help you change Evening review\./.test(await body()), await body());
check("under 60 seconds", seconds < 60, `${seconds}s`);
check("no streak words", !/streak|in a row|points|badge/i.test(await body()));
await shot("done");
const mid = await page.evaluate(() => fetch("/api/settings/evening").then((r) => r.json()));
check("the evening ping is off", mid.enabled === false || mid.settings?.enabled === false, JSON.stringify(mid));

// Bring it back (the database ends where it started).
await page.goto(BASE + "/?again=1#serving/uncover");
await heading("Is this still serving you?");
await page.getByRole("button", { name: "Start" }).click();
for (const r of before.active.filter((a) => a.key !== "evening_ping")) { await heading(r.label); await page.getByRole("button", { name: "Keep it" }).click(); }
await heading("Bring any back?");
await page.getByRole("button", { name: "Evening ping" }).click();
check("toggle shows pressed", (await page.getByRole("button", { name: "Evening ping" }).getAttribute("aria-pressed")) === "true");
await shot("back");
await page.getByRole("button", { name: "Done" }).click();
await heading("Done.");
check("says it is back on", /Back on: Evening ping\./.test(await body()));
const after = await page.evaluate(() => fetch("/api/rituals").then((r) => r.json()));
check("all rituals on again", after.dropped.length === 0, JSON.stringify(after.dropped));
await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("serving: all passed");
