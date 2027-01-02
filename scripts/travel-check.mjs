import { auditedShot } from "./state-audit.mjs";
// Travel day mode walk-through (M8). Needs a finished First Uncover (run after scripts/screens.mjs, as in npm run gates).
// 390 x 844, dark and light. Local dev has no calendar links, so the manual "Travel today?" path is checked here;
// calendar detection is covered by test/travel.test.ts.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/travel-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "/tmp/travel-check";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", serviceWorkers: "block" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const calm = [];
page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/api/calm/sessions")) calm.push(JSON.parse(r.postData() ?? "{}")); });
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  (${detail})`}`); if (!ok) failed++; };
const shot = async (name) => {
  await page.waitForTimeout(300);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(page, { path: `${OUT}/travel-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const stage = (key) => page.locator(`[data-stage="${key}"]`);

// Start clean for today.
await page.request.post(BASE + "/api/travel", { data: { action: "off" } });

// Home: the door is there while travel day is off.
await page.goto(BASE + "/");
await btn("Travel today?").waitFor();
check("Home: Travel today? door", true);
const t0 = Date.now();
await btn("Travel today?").click();
await page.getByRole("heading", { name: "Travel today?" }).waitFor();
check("off screen says you said it is not a travel day", await page.getByText("You said today is not a travel day.").isVisible());
await page.getByLabel("Flight time (optional)").fill("14:05");
await page.getByRole("radio", { name: "45 min" }).click();
check("no sideways scroll (off)", !(await overflow()));
await shot("off");
await btn("Start travel day").click();
await page.getByRole("heading", { name: "Next: Leave home" }).waitFor();
check("leave-by line from the flight time", await page.getByText("Leave by 11:12 AM. Be at the airport by 12:35 PM. Flight at 2:05 PM.").isVisible());
check("one-pocket check on the current stage", await page.getByText("One-pocket check").isVisible());
check("one thing today line", await page.getByText("Today, one thing is enough. Home shows one, not three.").isVisible());
check("no sideways scroll (on)", !(await overflow()));
await shot("on");

for (const k of ["home", "car", "security"]) await stage(k).click();
await page.getByRole("button", { name: "Box breath at the gate (2 min)" }).waitFor();
check("gate offers the box breath", true);
check("done stages are marked", (await stage("car").getAttribute("aria-pressed")) === "true");
await shot("gate");
await btn("Box breath at the gate (2 min)").click();
await page.getByText("Box breath. In 4, hold 4, out 4, hold 4.").waitFor();
await btn("Okay").click();
await page.waitForTimeout(1200);
await btn("Done").click();
await btn("Skip").click();
for (let i = 0; i < 30 && !calm.length; i++) await page.waitForTimeout(100);
check("gate breath logged with trigger travel", calm[0]?.protocol === "box" && calm[0]?.trigger === "travel", JSON.stringify(calm));
const seconds = (Date.now() - t0) / 1000;
check("turn on and reach the gate in 60 s or less", seconds <= 60, `${seconds}s`);

// Home: the travel card replaces the door; the top three becomes one thing.
await page.goto(BASE + "/?t=1");
await page.locator(".travel-btn").waitFor();
check("Home: travel card with the next stage", await page.locator(".travel-btn").getByText("Next: Gate").isVisible());
check("Home: no door while travel day is on", (await page.getByRole("button", { name: "Travel today?" }).count()) === 0);
const tops = page.locator(".tops");
if (await tops.count()) {
  check("Home: one thing, not three", (await tops.locator(".top3").count()) === 1 && (await tops.getByText("Today's one thing").isVisible()));
}
await shot("home");

// Finish the trip.
await page.locator(".travel-btn").click();
await page.getByRole("heading", { name: "Next: Gate" }).waitFor();
for (const k of ["gate", "board", "arrive", "hotel"]) await stage(k).click();
await page.getByText("You made it.", { exact: false }).waitFor();
check("all stages done: You made it", true);
await shot("landed");
await btn("End travel day").click();
await page.waitForTimeout(500);
await page.goto(BASE + "/?t=2");
await btn("Travel today?").waitFor();
check("End travel day brings the door back", true);

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `travel-check: ${failed} failed` : `travel-check: all passed (${Math.round(seconds)} s)`);
if (failed) process.exitCode = 1;
