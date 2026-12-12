import { auditedShot } from "./state-audit.mjs";
// M6 walk-through (uploaded master prompt v1 gaps): Home energy and time, Too big, coach thread changes with a
// confirm tap, and the breathing page in the offline cache. Local dev server, after First Uncover (the gates do).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/m6-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { sql } from "./local-fixture.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York" });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/m6-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(400);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

// ---- Home: energy and time, one tap each (item 7) ----
await page.goto(BASE + "/");
await page.getByText("Today's one thing").waitFor();
await settle();
const energy = page.locator("[data-energy='low']");
check("Home leads with one short step", await page.locator(".stepcard .start.primary").isVisible() && !(await energy.isVisible()));
const startBox = await page.locator(".stepcard .start").boundingBox();
check("two-minute Start fits the first viewport", startBox && startBox.y >= 0 && startBox.y + startBox.height <= 844);
await page.getByText("Adjust energy and time").click();
check("energy chips show", await energy.isVisible());
await energy.click();
await page.locator("[data-energy='low'][aria-checked='true']").waitFor();
await page.locator("[data-minutes='15']").click();
await page.locator("[data-minutes='15'][aria-checked='true']").waitFor();
check("both taps kept", (await page.locator("[data-energy='low']").getAttribute("aria-checked")) === "true");
check("no sideways scroll on Home", !(await overflow()));
await shot("home-now");

// ---- Too big (item 3): the next step becomes its first 2 minutes ----
const tooBig = page.locator("[data-too-big]");
check("Too big shows next to Start", await tooBig.isVisible());
await tooBig.click();
await page.getByText("First 2 minutes").waitFor();
check("the step card now shows the first 2 minutes", true);
await shot("too-big");
const step = await page.locator(".stepcard .txt span:last-child").innerText();
await page.locator(".stepcard .start").click();
await page.getByRole("timer").waitFor();
check("the timer keeps the smaller step", await page.locator(".step-caption").innerText() === step);
await settle();
const confirmed = page.waitForResponse(r => r.url().endsWith("/api/home/frozen/done"));
await page.getByRole("button", { name: "I started. Done." }).click();
check("confirmed start saved", (await confirmed).ok());
check("E19 counts a confirmed focus day", sql("SELECT COUNT(DISTINCT date) AS n FROM friction_metrics WHERE flow='focus' AND skipped=0")[0].n === 1);
await page.getByText("Today's one thing").waitFor();

// ---- Coach chat: park a thread after a confirm tap (item 4) ----
const tid = sql("SELECT id FROM threads WHERE domain != 'Self' AND status NOT IN ('killed','done','parked') ORDER BY id LIMIT 1")[0].id;
await page.route("**/api/coach/message", (route) => route.fulfill({ json: { conversation_id: null, stored: false, reply: "You said it can wait. Park it, and it comes back in 30 days.", action: { kind: "park", threadId: tid } } }));
await page.goto(BASE + "/#coach");
await page.getByRole("heading", { name: /What do you/ }).waitFor();
await settle();
await page.getByRole("button", { name: "Too many things" }).click();
const park = page.locator("[data-thread-change='park']").last();
await park.waitFor();
check("the park button names the thread and the 30 days", /^Park .+ for 30 days$/.test(await park.innerText()), await park.innerText());
check("nothing changes before the tap", sql(`SELECT status FROM threads WHERE id = ${tid}`)[0].status !== "parked");
await shot("coach-park");
await park.click();
await page.getByText("Parked. It comes back in 30 days.").waitFor();
check("the tap parks the thread", sql(`SELECT status FROM threads WHERE id = ${tid}`)[0].status === "parked");
await page.unroute("**/api/coach/message");

// ---- Breathing offline (item 2): /breathe is in the service worker's shell cache ----
await page.goto(BASE + "/");
await page.evaluate(() => navigator.serviceWorker?.ready);
await page.waitForTimeout(1500);
const cached = await page.evaluate(async () => {
  const keys = await caches.keys();
  for (const k of keys) { const c = await caches.open(k); if (await c.match("/breathe")) return true; }
  return false;
});
check("breathing page is precached for offline use", cached);

await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("m6: all passed");
