import { auditedShot } from "./state-audit.mjs";
// Reset walk-through (pause and break a spiral). Run after scripts/screens.mjs on a fresh local DB.
//   BASE=http://localhost:8788 OUT=docs/screens SCALE=2 node scripts/reset-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "/tmp/reset-check";
const SCALE = Number(process.env.SCALE ?? 1);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, reducedMotion: "reduce" });
const errors = [];
const posted = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("request", (r) => r.method() === "POST" && posted.push(r.postData() ?? ""));
let fails = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); if (!ok) fails++; };
const shot = async (name) => {
  await page.waitForTimeout(350);
  for (const t of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), t);
    await auditedShot(page, { path: `${OUT}/reset-${name}-${t}.png` });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const btn = (name) => page.getByRole("button", { name, exact: true }).first();

await page.clock.install();
await page.goto(BASE + "/");
await page.getByRole("button", { name: /^Pause and reset/ }).first().waitFor();
await shot("home");
await page.getByRole("button", { name: /^Pause and reset/ }).first().click();
await page.getByRole("heading", { name: "You stopped. Good." }).waitFor();
await page.getByRole("radio", { name: "4, Very loud" }).click();
await shot("stop");
await btn("Breathe first").click();
await page.waitForTimeout(500);
await shot("breathe");
// End the breath overlay: run the clock past the protocol, or close it.
await page.clock.fastForward("02:00");
// The breath overlay ends with Done (no mood question in a reset).
const done = page.locator(".uc-calm__primary");
if (await done.count()) await done.click().catch(() => {});
await page.getByRole("heading", { name: "What is spinning?" }).waitFor({ timeout: 10000 });
check("breath leads to Name it", true);
await page.getByRole("radio", { name: "Too many things" }).click();
check("one honest line per choice", await page.getByText("You only need the next one.").isVisible());
await shot("name");
await btn("Next").click();
await page.getByRole("heading", { name: "Put it down." }).waitFor();
await page.getByRole("textbox").fill("PRIVATE-SPIRAL-TEXT everything is late and Jaime is upset");
await shot("put-down");
await btn("Put it down").click();
await page.getByRole("heading", { name: "Move your body." }).waitFor();
check("put-down text never sent", !posted.some((p) => p.includes("PRIVATE-SPIRAL-TEXT")));
await shot("body");
await btn("Drink a glass of water").click();
await shot("body-timer");
await page.clock.fastForward("01:01");
await page.getByRole("heading", { name: "What now?" }).waitFor();
await page.getByRole("radio", { name: "2, Some noise" }).click();
check("before and after shown", await page.getByText("From 4 to 2.").isVisible());
await page.getByRole("button", { name: /^Back to / }).waitFor();
await shot("next");
const saved = page.waitForResponse((r) => r.url().endsWith("/api/reset"));
await page.getByRole("button", { name: /^Back to / }).click();
check("reset logged", (await saved).status() === 201);
await page.waitForTimeout(400);
check("back to the one thing opens a focus start", /^#focus\/(start\/\d+|session)$/.test(await page.evaluate(() => location.hash)));

// Crisis words in Put it down show the care card and stop the flow.
await page.evaluate(() => (location.hash = "#reset/test"));
await btn("Skip the breath").click();
await page.getByRole("radio", { name: "Something else" }).click();
await btn("Next").click();
await page.getByRole("textbox").fill("I want to kill myself");
await btn("Put it down").click();
check("crisis words show the 988 care card", await page.getByText("I am glad you told me.").isVisible());
check("no Skip past the care card", (await page.getByRole("button", { name: "Skip", exact: true }).count()) === 0);
check("crisis text never sent", !posted.some((p) => p.includes("kill myself")));
await shot("crisis");

await browser.close();
check("no console errors", errors.length === 0, errors.join(" | "));
console.log(fails ? `${fails} failed` : "all passed");
if (fails) process.exitCode = 1;
