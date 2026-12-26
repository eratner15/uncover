import { auditedShot } from "./state-audit.mjs";
// Uncover build path walk-through (2026-12-06): the Uncover door, Merge threads, Paths with master prompts.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/build-check.mjs
// Local dev has no API key, so both screens use the plain finder and plain paths.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York" });
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/build-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(400);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const body = () => page.locator("body").innerText();

await page.goto(BASE + "/");
await page.getByText("Today's one thing").waitFor();
await settle();
await page.getByRole("button", { name: /Uncover: build path/ }).click();
await page.getByRole("heading", { name: "Build path" }).waitFor();
await page.waitForTimeout(800);
check("Uncover home has its 4 doors", (await page.getByRole("button", { name: /Where you are, and what next|Merge threads|Restart a project|Your map/ }).count()) === 4);
const fuOpen = await page.getByRole("button", { name: "Continue First Uncover" }).isVisible();
const fuApi = await page.evaluate(() => fetch("/api/onboarding").then((r) => r.json()).then((s) => !!s.firstUncoverOpen).catch(() => null));
check("Continue First Uncover shows in Uncover only while it is open", fuApi === null || fuOpen === fuApi, `${fuOpen} vs ${fuApi}`);
await shot("home");

// Merge
await page.getByRole("button", { name: /Merge threads/ }).click();
await page.getByRole("heading", { name: "Merge threads" }).waitFor();
await settle();
const card = page.locator("[data-merge]").filter({ has: page.locator('input[aria-label="Name for Nostalgia revival"]') });
check("suggests Nostalgia revival (Nostalogic + Family TV block)", (await card.count()) === 1 && /Nostalogic/.test(await card.innerText()) && /Family TV block/.test(await card.innerText()));
check("research tools are one suggested group", /Research pipeline/.test(await page.locator("[data-merge] input").evaluateAll((els) => els.map((e) => e.value).join("|"))));
check("no sideways scroll on Merge", !(await overflow()));
check("no em dashes on Merge", !(await body()).includes("—"));
await shot("merge");
await card.locator("input").fill("Street lights");
await card.getByRole("radio", { name: "Make Family TV block the lead" }).click();
await card.getByRole("button", { name: "Merge these" }).click();
await page.getByText("Merged", { exact: true }).waitFor();
await settle();
const m = await page.evaluate(() => fetch("/api/merge").then((r) => r.json()));
check("merge saved with the new name", m.merged[0]?.name === "Street lights" && m.merged[0].members.length === 2, JSON.stringify(m.merged[0]));
const r1 = await page.evaluate(() => fetch("/api/restart").then((r) => r.json()));
check("merged thread is one entry in Restart", r1.threads.some((t) => t.name === "Street lights") && !r1.threads.some((t) => t.name === "Nostalogic"));
await shot("merged");
await page.getByRole("button", { name: "Undo" }).first().click();
await page.waitForTimeout(600);
const r2 = await page.evaluate(() => fetch("/api/restart").then((r) => r.json()));
check("undo brings both threads back", r2.threads.some((t) => t.name === "Nostalogic") && r2.threads.some((t) => t.name === "Family TV block"));

// Paths
await page.goto(BASE + "/#paths");
await page.getByRole("heading", { name: "Where you are, and what next" }).waitFor();
await page.locator("[data-path]").first().waitFor();
await settle();
check("3 paths", (await page.locator("[data-path]").count()) === 3);
await page.locator("[data-path]").first().getByRole("button", { name: "Copy master prompt" }).click();
await page.getByText("Copied. Paste it into a new Claude Code session.").first().waitFor();
const clip = await page.evaluate(() => navigator.clipboard.readText());
check("master prompt copied with the rules", clip.startsWith("# Master prompt: ") && clip.includes("Never Netlify") && clip.includes("STATUS.md"), clip.slice(0, 100));
await page.locator("[data-path]").first().getByRole("button", { name: "Show the prompt" }).click();
check("no sideways scroll on Paths", !(await overflow()));
check("no em dashes on Paths", !(await body()).includes("—"));
await shot("paths");
await page.waitForTimeout(800);
await page.locator(".top").last().getByRole("button", { name: "Back", exact: true }).click();
await page.getByRole("heading", { name: "Build path" }).waitFor();
await page.waitForTimeout(500);
check("Uncover home shows Path A", /Path A: /.test(await body()));
await page.getByRole("button", { name: "Coach" }).click();
await page.getByText("Today's one thing").waitFor();
check("Coach door goes back to the daily Home", true);

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `build-check: ${failed} failed` : "build-check: all passed");
if (failed) process.exitCode = 1;
