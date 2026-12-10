// Playwright walk-through of the evening review at 390 x 844, dark and light. Local dev server only.
// Usage: bash scripts/dev-reset.sh && BASE=http://localhost:8788 node scripts/evening-screens.mjs
// Voice path: the mic is Chromium's fake device and /api/evening/voice is mocked (local dev has no Workers AI).
// Text path, skip and crisis use the real local API (keyword parse, since local dev has no Anthropic key).
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
const SCALE = Number(process.env.SCALE ?? 2);
mkdirSync(OUT, { recursive: true });

const sql = (q) => execFileSync("npx", ["wrangler", "d1", "execute", "uncover", "--local", "--command", q], { stdio: "pipe" });

// Tonight's review date in New York, with the 4 a.m. rollover (src/evening/routes.ts eveningDate).
const fmt = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(d);
const parts = Object.fromEntries(fmt(new Date()).map((p) => [p.type, p.value]));
const date = Number(parts.hour) < 4
  ? Object.fromEntries(fmt(new Date(Date.now() - 5 * 3600_000)).map((p) => [p.type, p.value]))
  : parts;
const DAY = `${date.year}-${date.month}-${date.day}`;
sql(`INSERT INTO checkins (type, date, top_three) VALUES ('morning', '${DAY}', '["Portico slide one","Call the printer","Gym at 6"]')`);
sql(`INSERT INTO wins (date, text, domain) VALUES ('2026-12-01', 'On time for the LCS research call', 'LCS'), ('2026-12-02', 'Merged the Aria onboarding fix', 'Cafecito'), ('2026-12-03', 'Swam 1,000 yards', 'Personal')`);

const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, reducedMotion: "reduce", permissions: ["microphone"] });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

async function shot(name) {
  await page.waitForTimeout(450);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.screenshot({ path: `${OUT}/evening-${name}-${theme}.png` });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
}
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
async function tap(name) {
  await page.waitForTimeout(320); // screens ignore taps for 300 ms after they appear
  await btn(name).click();
}
const timings = {};

// ---- Voice path (push tap opens /evening?mic=1) ----
await page.route("**/api/evening", async (route) => {
  if (route.request().method() !== "GET") return route.continue();
  const res = await route.fetch();
  const body = await res.json();
  await route.fulfill({ response: res, json: { ...body, voice: true } });
});
await page.route("**/api/evening/voice", (route) =>
  route.fulfill({
    json: {
      crisis: false,
      transcript: "Rose was dinner with the kids, no phones. Thorn, I left late for the three o'clock again. Bud is the Portico sample report. Biggest win, shipped the digest fix. Oh, and an idea for a pool timer app.",
      fields: { rose: "Dinner with the kids, no phones.", thorn: "Left late for the 3:00 meeting.", bud: "Portico sample report is close.", biggest_win: "Shipped the digest fix.", grateful_for: null, tomorrow_first_step: "Portico slide one" },
      ideas: ["A pool timer app"],
      win_domain: "Cafecito",
      source: "model",
    },
  }));

let t0 = Date.now();
await page.goto(BASE + "/evening");
await page.getByRole("heading", { name: /Rose, thorn, bud/ }).waitFor();
await shot("prompt");
await btn("Record a voice note").click();
await page.getByText("Listening. Tap to stop.").waitFor();
await page.waitForTimeout(1200);
await shot("recording");
await btn("Stop recording").click();
await page.getByRole("heading", { name: "Here is your day." }).waitFor();
await shot("card");
await tap("Fix one field");
await shot("fix-pick");
await tap("Fix Thorn");
await page.getByRole("textbox").fill("Left late for the 3:00 again. Third time this week.");
await shot("fix");
await tap("Save");
await page.getByRole("checkbox", { name: "Portico slide one" }).click();
await page.getByRole("checkbox", { name: "Gym at 6" }).click();
await shot("card-fixed");
await tap("Looks right");
await page.getByRole("heading", { name: /Done/ }).waitFor();
timings.voice_ms = Date.now() - t0;
await shot("done");
await page.unroute("**/api/evening");

// ---- Wins Wall ----
await page.goto(BASE + "/wins");
await page.getByRole("heading", { name: "Wins Wall" }).waitFor();
await shot("wins");
await page.getByRole("radio", { name: /^Cafecito/ }).click();
await page.waitForTimeout(300);
await shot("wins-cafecito");

// M6 item 5: one thread touched today, so the card asks for one line about it.
sql(`UPDATE threads SET last_activity_at = '${new Date().toISOString()}' WHERE id = (SELECT id FROM threads WHERE domain != 'Self' ORDER BY id LIMIT 1)`);
// ---- Already done tonight, then the text path (no voice in local dev) ----
await page.goto(BASE + "/evening");
await page.getByRole("heading", { name: "Tonight's review is done." }).waitFor();
await shot("already");
sql(`DELETE FROM evening_reviews`);
t0 = Date.now();
await page.goto(BASE + "/evening");
await page.getByRole("textbox").waitFor();
await shot("text");
await page.getByRole("textbox").fill("Rose was a long walk with Sam after work. Thorn: the LCS deck took all afternoon. Bud is the Aria beta next week. Biggest win: sent the research note on time. Tomorrow first step: open the Portico doc.");
await tap("Read it");
await page.getByRole("heading", { name: "Here is your day." }).waitFor();
// M4 item 2: one optional anger tap. Tap twice to clear, then pick "Caught it".
// Local dev has no encryption key, so the server answers saved:false; test/catchlog.test.ts covers storage.
const check = (name, ok, detail = "") => { if (!ok) errors.push(`check failed: ${name} ${detail}`); };
const radio = (name) => page.getByRole("radio", { name, exact: true });
await page.waitForTimeout(320);
await radio("Snapped").click();
await radio("Snapped").click();
check("catch tap toggles off", (await radio("Snapped").getAttribute("aria-checked")) === "false");
await radio("Caught it").click();
check("catch tap is on", (await radio("Caught it").getAttribute("aria-checked")) === "true");
check("no score or streak words on the card", !/streak|score|points|badge/i.test(await page.locator("body").innerText()));
{ const line = page.locator("[data-thread-line]").first();
  check("card lists a thread touched today", await line.isVisible());
  await line.fill("Slide one is done.");
}
await shot("card-text");
const catchPost = page.waitForRequest((r) => r.url().endsWith("/api/catch") && r.method() === "POST");
await tap("Looks right");
await page.getByRole("heading", { name: /Done/ }).waitFor();
timings.text_ms = Date.now() - t0;
{ const req = await catchPost;
  const res = await req.response();
  check("catch tap posts the picked day", req.postDataJSON()?.day === "caught", req.postData() ?? "");
  check("catch reply is ok", res?.status() === 200 && (await res.json()).ok === true, String(res?.status())); }

{ const r = JSON.parse(execFileSync("npx", ["wrangler", "d1", "execute", "uncover", "--local", "--json", "--command", "SELECT COUNT(*) AS n FROM thread_events WHERE source = 'evening' AND summary = 'Evening update: Slide one is done.'"], { stdio: "pipe" }).toString())[0].results[0];
  check("thread line saved as one evening event", r.n === 1, JSON.stringify(r)); }

// ---- M6 item 5: a thorn about a snap offers the chain analysis and a repair line ----
sql(`DELETE FROM evening_reviews`);
await page.goto(BASE + "/evening");
await page.getByRole("textbox").waitFor();
await page.getByRole("textbox").fill("Rose was the walk. Thorn: I snapped at Sam at dinner. Biggest win: shipped the fix.");
await tap("Read it");
await page.getByRole("heading", { name: "Here is your day." }).waitFor();
await tap("Looks right");
await page.getByRole("heading", { name: /Done/ }).waitFor();
check("anger thorn offers the chain analysis", await page.locator("[data-anger='chain']").isVisible());
check("anger thorn offers a repair line", await page.getByRole("link", { name: "Draft a repair line" }).isVisible());
await shot("done-anger");

// ---- Rough day, skip ----
sql(`DELETE FROM evening_reviews`);
await page.goto(BASE + "/evening");
await page.getByRole("textbox").waitFor();
await tap("Rough day, skip");
await page.getByText("Rough day noted.").waitFor();
await shot("skip-done");

// ---- Crisis protocol (stops the review, gives 988, stores nothing) ----
sql(`DELETE FROM evening_reviews`);
await page.goto(BASE + "/evening");
await page.getByRole("textbox").waitFor();
await page.getByRole("textbox").fill("Thorn: honestly I do not want to be alive anymore.");
await tap("Read it");
await page.getByRole("heading", { name: "I am glad you said it." }).waitFor();
await shot("crisis");

const rows = JSON.parse(execFileSync("npx", ["wrangler", "d1", "execute", "uncover", "--local", "--json", "--command",
  "SELECT (SELECT COUNT(*) FROM evening_reviews) AS reviews, (SELECT COUNT(*) FROM wins) AS wins, (SELECT COUNT(*) FROM idea_inbox) AS ideas, (SELECT COUNT(*) FROM friction_metrics WHERE flow='evening_review') AS friction, (SELECT done FROM checkins LIMIT 1) AS done, (SELECT COUNT(*) FROM run_log WHERE job='crisis_protocol') AS crisis"], { stdio: "pipe" }).toString())[0].results[0];

await browser.close();
console.log(JSON.stringify({ timings, db: rows, errors }, null, 2));
if (errors.length) process.exit(1);
