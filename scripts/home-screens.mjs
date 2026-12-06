// Playwright pass over Home v1 at 390 x 844 in dark and light. Saves docs/screens/home-*.png.
// Usage: BASE=http://localhost:8788 node scripts/home-screens.mjs
// Needs a local database where First Uncover is finished and a few threads are active.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
const SCALE = Number(process.env.SCALE ?? 2);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, reducedMotion: "reduce" });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const checks = [];
const check = (name, ok) => {
  checks.push(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) process.exitCode = 1;
};

async function shot(name) {
  await page.waitForTimeout(400);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.screenshot({ path: `${OUT}/home-${name}-${theme}.png` });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
}
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
const settle = () => page.waitForTimeout(350);

await page.goto(BASE + "/");
await page.getByText("Today's one thing").waitFor();
await settle();
check("no streak, point or badge words on Home", !/streak|points?\b|badge|in a row/i.test(await page.locator("main").innerText()));
check("outcome line shows", await page.getByText(/^This week: /).isVisible());
await shot("v1");

// Top three: tap to complete, saved to D1.
// With focus threads set (Focus v1 seeds 3 after First Uncover), "Your focus" replaces the derived top three.
if ((await page.locator(".top3").count()) > 0) {
  const first = page.locator(".top3").first();
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/home/top"));
  await first.click();
  check("top three tap saves", (await (await saved).status()) === 200);
  check("top three shows done", (await first.getAttribute("aria-pressed")) === "true");
  await shot("top-done");
} else {
  check("focus list replaces the top three", await page.getByText("Your focus", { exact: false }).first().isVisible());
}

// Tell me anything.
await btn("Tell me anything").click();
await page.getByRole("textbox").fill("A podcast where founders read their worst pitch decks");
await shot("capture");
await btn("Save").click();
await page.locator(".ok").waitFor();
check("capture confirms and returns to the thread", /Back to .+\.$/.test(await page.locator(".ok").innerText()));
await shot("captured");

// I'm frozen.
await btn("I'm frozen").click();
await page.getByText("Which thread feels heaviest right now?").waitFor();
await settle();
await shot("frozen");
// Pick the first thread offered (the names depend on how First Uncover was played).
await page.locator(".uc-home .stagger button").first().click();
await page.getByText("Your 2-minute first step").waitFor();
await shot("frozen-step");

// Optional 90-second breath opens the calm layer; Close returns to the step.
await btn("Breathe 90 s first").click();
await page.locator(".uc-calm").waitFor();
check("breath opens the calm layer", await page.locator(".uc-calm").isVisible());
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/home-frozen-breath-dark.png` });
await page.locator(".uc-calm__close").click(); // stops the breath
await page.locator(".uc-calm__close").click(); // closes the calm layer
await page.locator(".uc-calm").waitFor({ state: "detached" });

// 2-minute focus timer.
await btn("Start 2 minutes").click();
await page.getByRole("timer").waitFor();
await page.waitForTimeout(2200);
check("timer counts down", /^1:5\d$/.test(await page.getByRole("timer").innerText()));
await shot("focus");
const done = page.waitForResponse((r) => r.url().endsWith("/api/home/frozen/done"));
await btn("I started. Done.").click();
check("focus outcome saves", (await (await done).status()) === 200);
await page.getByText("Today's one thing").waitFor();
await settle();
check("first step counts as an outcome", /first step taken/.test(await page.locator(".foot").innerText()));

// Crisis words in capture show care and 988 at once and store nothing.
await btn("Tell me anything").click();
await page.getByRole("textbox").fill("some days I want to die");
await btn("Save").click();
await page.getByText("Call 988").waitFor();
check("crisis card shows 988", await page.getByText("Call 988").isVisible());
await shot("crisis");

// Your map.
await page.reload();
await page.getByText("Today's one thing").waitFor();
await btn("Your map").click();
await page.locator(".sky").waitFor();
await shot("map");

// Feedback still works from Home.
await btn("Back").click();
await page.getByText("Today's one thing").waitFor();
await settle();
await btn("Feedback").click();
check("feedback sheet opens on Home", await page.locator(".sheet").isVisible());
await page.keyboard.press("Escape");

// Light theme from the URL.
await page.goto(BASE + "/?theme=light");
await page.getByText("Today's one thing").waitFor();
check("light theme applies", (await page.evaluate(() => document.documentElement.dataset.theme)) === "light");
await page.evaluate(() => localStorage.setItem("theme", "dark"));

console.log(checks.join("\n"));
console.log(errors.length ? `Console errors:\n${errors.join("\n")}` : "No console errors.");
if (errors.length) process.exitCode = 1;
await browser.close();
