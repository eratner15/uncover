import { auditedShot } from "./state-audit.mjs";
// Playwright walk-through of First Uncover at 390 x 844. Saves each screen in dark and light themes.
// Usage: BASE=http://localhost:8788 node scripts/screens.mjs   (needs a fresh database)
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
const SCALE = Number(process.env.SCALE ?? 2);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, reducedMotion: process.env.MOTION === "on" ? "no-preference" : "reduce" });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

let n = 0;
async function shot(name) {
  n++;
  await page.waitForTimeout(500); // fade-in
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(page, { path: `${OUT}/${String(n).padStart(2, "0")}-${name}-${theme}.png` });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
}
/** Taps a button and, if it saves, waits for the save and the new screen. */
async function tapLocator(loc) {
  const saved = page.waitForResponse((r) => r.url().includes("/api/onboarding") && r.request().method() === "POST", { timeout: 4000 }).catch(() => null);
  await loc.click();
  if (await saved) await page.waitForTimeout(350); // the app ignores taps for 300 ms after a new screen
}
const tap = (name) => tapLocator(page.getByRole("button", { name, exact: true }).first());
const heading = () => page.locator("h1,h2").first().textContent();

await page.goto(BASE + "/");
await page.getByRole("heading", { name: "Breathe with the circle." }).waitFor();
await shot("arrive");
await tap("I'm here");

await page.getByRole("heading", { name: "What we know" }).waitFor();
await shot("beliefs");
await tap("Not quite");
await page.getByRole("textbox").fill("It is closer to 55 / 30 / 15 right now.");
await shot("beliefs-not-quite");
await tap("Save");
while ((await heading()) === "What we know") await tap("Yes");

await page.getByRole("heading", { name: "Sweep every thread" }).waitFor();
await shot("sweep");
const pattern = ["Alive", "Stuck", "Parked", "Dead", "Stuck", "Alive", "Not sure", "Parked", "Alive", "Dead"];
for (let i = 0; (await heading()) === "Sweep every thread"; i++) await tap(pattern[i % pattern.length]);

await shot("cull");
await tapLocator(page.locator(".chip").first());
await tapLocator(page.getByRole("button", { name: /^(Let \d+ go and continue|Continue)$/ }));

await page.getByRole("heading", { name: "Your constellation" }).waitFor();
await shot("reveal");
await tap("Rank what is left");

await page.getByRole("heading", { name: "Head to head" }).waitFor();
await shot("tourney");
while ((await heading()) === "Head to head") await tap("Too close. Keep the top one.");

await page.getByRole("heading", { name: "Your ranking" }).waitFor();
await shot("ranked");
await tap("Go deep on number 1");

await shot("deep-decide");
await tap("Yes");
await shot("deep-next-step");
await tapLocator(page.locator(".btn.opt").first());
await tap("Revenue");
await tap("First paying customer");
await tap("It is too big");
await tap("A GitHub repo");
await shot("deep-anything");
await tap("Say more");
await shot("say-more");
await page.getByRole("textbox").fill("Talk to Jaime before the next build.");
await tap("Save");
for (let i = 1; i < 7; i++) await tap("Not now. Park it.");

await page.getByRole("heading", { name: "That is your top 7." }).waitFor();
await shot("seven");
await tap("Stop here. Show my home.");
await page.getByRole("button", { name: "Continue First Uncover" }).waitFor();
await shot("home");

await browser.close();
if (errors.length) {
  console.error("Console errors:\n" + errors.join("\n"));
  process.exit(1);
}
console.log(`Saved ${n * 2} screenshots to ${OUT}`);
