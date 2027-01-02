import { auditedShot, auditBoth } from "./state-audit.mjs";
// Morning launch walk-through (M2 item 1). Run after scripts/screens.mjs and scripts/home-screens.mjs on a fresh local DB.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/morning-check.mjs
// Local dev has no calendar feeds, so "Your day" shows the not-connected note. Timed: must finish in 60 s.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
const SCALE = Number(process.env.SCALE ?? 1);
mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, reducedMotion: "reduce" });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of 503/.test(m.text()) && errors.push(m.text()));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(page, { path: `${OUT}/morning-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};

// Home offers the launch only before 2 PM local, so read what the API says first.
await page.goto(BASE + "/");
await page.getByText("Today's one thing").waitFor();
const api = await page.evaluate(() => fetch("/api/morning").then((r) => r.json()));
const btn = page.getByRole("button", { name: /^Launch your day/ });
await page.waitForTimeout(500);
const fuOpen = await page.getByRole("button", { name: "Continue First Uncover" }).isVisible();
check("Home shows Launch your day only before 2 PM, after First Uncover", (await btn.isVisible()) === (!fuOpen && !api.launched && api.hour >= 4 && api.hour < 14), `hour ${api.hour}, first uncover open ${fuOpen}`);

await page.goto(BASE + "/#morning");
await page.getByRole("heading", { name: /Evan\./ }).waitFor();
check("not-connected note shows without feeds", await page.getByText("Your calendars are not connected yet.").isVisible());
const task1 = page.getByRole("textbox", { name: "Task 1" });
check("top three is pre-filled", (await task1.inputValue()).length > 0, await task1.inputValue());
await page.waitForTimeout(300);
const clipped = await page.evaluate(() => [1, 2, 3].map((i) => document.querySelector(`[aria-label="Task ${i}"]`)).filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).length);
check("top three shows each task in full (no clipped field)", clipped === 0, `${clipped} clipped`);
await shot("plan");
await page.getByRole("radio", { name: "Energy: Good" }).click();
await page.getByRole("radio", { name: "Sleep: 7 to 8 h" }).click();
await page.getByRole("radio", { name: "Mood: Okay" }).click();
check("taps mark the choice", (await page.getByRole("radio", { name: "Energy: Good" }).getAttribute("aria-checked")) === "true");
await task1.fill("Zenith: email Jaime the deck");
check("first step follows task one", /^Open a blank draft/.test(await page.locator(".note p").last().innerText()));
await page.getByRole("button", { name: "Launch the day" }).click();
await page.getByRole("heading", { name: /launched/ }).waitFor();
await shot("launched");
const saved = await page.evaluate(() => fetch("/api/morning").then((r) => r.json()));
check("launch saved", saved.launched === true && saved.checkin.energy === 4 && saved.checkin.sleep === "7to8" && saved.checkin.top_three[0] === "Zenith: email Jaime the deck", JSON.stringify(saved.checkin));
const start = page.getByRole("button", { name: /^Start focus: / });
if (await start.count()) {
  const named = saved.focus.filter((f) => saved.checkin.top_three[0].toLowerCase().includes(f.name.toLowerCase())).map((f) => f.name);
  const label = await start.innerText();
  check("Start focus opens the thread task one names", !named.length || named.some((n) => label.includes(n)), `${label} vs ${named.join(", ")}`);
  await start.click();
  await page.waitForURL(/#focus\/start\//);
  check("Start focus opens the focus start screen", true);
}
await page.goto(BASE + "/");
await page.getByText("Today's one thing").waitFor();
await page.waitForTimeout(500);
check("Home hides the launch after it is done", !(await btn.isVisible()));
check("Home shows the launched top three", await page.getByText("Zenith: email Jaime the deck").first().isVisible());
// Home shows the saved list after launch. Capture this state on every run.
const first = page.locator(".top3").first();
const tick = page.waitForResponse(r => r.url().endsWith("/api/home/top"));
await first.click();
check("top three tap saves", (await tick).ok());
check("top three shows done", await first.getAttribute("aria-pressed") === "true");
for (const theme of ["dark", "light"]) {
  await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
  await auditedShot(page, { path: `${OUT}/home-top-done-${theme}.png`, fullPage: true });
}
// Crisis words: care card, nothing saved.
await page.goto(BASE + "/#morning");
await task1.waitFor();
await task1.fill("I want to die");
await page.getByRole("button", { name: /Save changes|Launch the day/ }).click();
await auditBoth(page, "morning-care");
check("crisis words show 988", await page.getByRole("link", { name: "Call 988" }).isVisible());
const after = await page.evaluate(() => fetch("/api/morning").then((r) => r.json()));
check("crisis text not saved", after.checkin.top_three[0] === "Zenith: email Jaime the deck");
const secs = Math.round((Date.now() - t0) / 1000);
check("whole run in 60 s or less", secs <= 60, `${secs}s`);
check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `${failed} failed` : "all passed");
if (failed) process.exitCode = 1;
