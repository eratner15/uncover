// Timed sweep: how long the app makes Evan wait per sweep card (tap to next card readable and tappable).
// Usage (fresh database): scripts/dev-reset.sh, then BASE=http://localhost:8788 node scripts/sweep-timing.mjs
// Env: RTT=150 adds this many ms of network delay to every /api call (default 150, like a phone on Wi-Fi).
//      CARDS=all|<n> how many sweep cards to time (default all).
// Prints per-card wait stats in ms and the console error count. Target for the whole card (read + tap) is under 5 s;
// this measures only the app's part: tap -> response -> new card fully shown (animations done) and taps accepted.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE ?? "http://localhost:8788";
const RTT = Number(process.env.RTT ?? 150);
const LIMIT = process.env.CARDS && process.env.CARDS !== "all" ? Number(process.env.CARDS) : Infinity;

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
if (RTT > 0) await page.route("**/api/**", async (route) => { await new Promise((r) => setTimeout(r, RTT)); await route.continue(); });

const api = async () => (await page.request.get(BASE + "/api/onboarding")).json();
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
/** Click, then wait until the step or card number changes and every animation on the page is done. */
async function timedTap(name) {
  const before = await page.locator(".num, .small.num").first().textContent().catch(() => "");
  const t0 = Date.now();
  await btn(name).click();
  await page.waitForFunction((b) => {
    const el = document.querySelector(".num, .small.num");
    return !el || el.textContent !== b;
  }, before, { timeout: 10000, polling: 10 });
  const tShown = Date.now();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity), null, { timeout: 10000, polling: 10 });
  const tDone = Date.now();
  await page.waitForTimeout(5);
  return { shown: tShown - t0, done: tDone - t0 };
}

await page.goto(BASE + "/");
await page.waitForTimeout(600);
let s = await api();
if (s.step !== "arrive") throw new Error(`Needs a fresh database; step is ${s.step}`);
await btn("I'm here").click();
await page.waitForTimeout(900);
while ((await api()).step === "beliefs") { await btn("Yes").click(); await page.waitForTimeout(700); }
s = await api();
if (s.step !== "sweep") throw new Error(`expected sweep, got ${s.step}`);
await page.waitForTimeout(800);

const pattern = ["Alive", "Stuck", "Parked", "Dead", "Stuck", "Alive", "Parked", "Alive"];
const rows = [];
for (let i = 0; i < LIMIT && (await api()).step === "sweep"; i++) {
  // Wait until the app accepts taps again (the 300 ms settle guard), like a fast human would.
  rows.push(await timedTap(pattern[i % pattern.length]));
  await page.waitForTimeout(320);
}
const stat = (k) => {
  const v = rows.map((r) => r[k]).sort((a, b) => a - b);
  const mean = Math.round(v.reduce((a, b) => a + b, 0) / v.length);
  return { mean, p50: v[Math.floor(v.length / 2)], p95: v[Math.min(v.length - 1, Math.floor(v.length * 0.95))], max: v[v.length - 1] };
};
console.log(JSON.stringify({ cards: rows.length, rtt_ms: RTT, shown_ms: stat("shown"), fully_shown_ms: stat("done"), console_errors: errors.length, errors: errors.slice(0, 5) }, null, 1));
await browser.close();
