import { auditedShot } from "./state-audit.mjs";
// Calm layer smart triggers (M7 item 3, MASTER_PROMPT.md section 9.2). Needs a finished First Uncover
// (run after scripts/screens.mjs, as in npm run gates). 390 x 844, dark and light.
//   9.2.4 low mood: #lift offers the 3 min settle (trigger low_mood), and the offer stays open after it.
//   9.2.5 evening: the review's done screen offers the 5 min guided wind-down (trigger evening).
//   9.2.6 hard thread: a focus start on a stuck or stalled thread offers the 90 s reset (trigger hard_thread);
//         a thread that is not stuck gets no offer.
//   (9.2.3 RSD is checked in scripts/rsd-check.mjs; 9.2.1 walk-out sigh in scripts/transition-check.mjs.)
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/calm-triggers-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "/tmp/calm-triggers";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", serviceWorkers: "block" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const logs = [];
page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/api/calm/sessions")) logs.push(JSON.parse(r.postData() ?? "{}")); });
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  (${detail})`}`); if (!ok) failed++; };
const shot = async (name) => {
  await page.waitForTimeout(250);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(page, { path: `${OUT}/calm-trigger-${name}-${theme}.png` });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
// Buttons inside the calm overlay only (the screen behind it can have its own Start or Done).
const calmBtn = (name) => page.locator(".uc-calm").getByRole("button", { name, exact: true }).first();
const waitLogs = async (n) => { for (let i = 0; i < 40 && logs.length < n; i++) await page.waitForTimeout(100); };

await page.clock.install();

// ---- 9.2.4 low mood: the settle from #lift.
await page.goto(BASE + "/#lift");
await page.getByRole("heading", { name: "One small thing." }).waitFor();
await btn("Settle first: 3 minute meditation").click();
await page.getByText("Three minutes to let your body slow down. Nothing to fix. Only notice.").waitFor();
check("lift: settle opens with no chips", await page.locator(".uc-calm__chips").count() === 0);
await shot("lift-settle");
await calmBtn("Okay").click();
await page.clock.fastForward(181_000);
await page.getByText("Finished.").waitFor();
await calmBtn("Good").click();
await waitLogs(1);
check("lift: settle logged with trigger low_mood and both moods", logs[0]?.protocol === "meditation" && logs[0]?.variant === "settle_3" && logs[0]?.trigger === "low_mood" && logs[0]?.mood_before === 3 && logs[0]?.mood_after === 4, JSON.stringify(logs[0]));
check("lift: the offer is still open after the settle", await page.getByRole("heading", { name: "One small thing." }).isVisible());

// ---- 9.2.5 evening: the guided wind-down after the review. Own page on the real clock (the review's
// save and screen change do not run under the fake clock).
{
  // Own context: the fake clock belongs to the whole context of `page`.
  const evCtx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", serviceWorkers: "block" });
  const ev = await evCtx.newPage();
  ev.on("pageerror", (e) => errors.push(String(e)));
  ev.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/api/calm/sessions")) logs.push(JSON.parse(r.postData() ?? "{}")); });
  const evBtn = (name) => ev.getByRole("button", { name, exact: true }).first();
  await ev.goto(BASE + "/evening");
  // A review may already exist today (other checks); its screen offers the same wind-down.
  await ev.getByRole("textbox").or(evBtn("Wind down: 5-minute settle")).first().waitFor();
  if (await ev.getByRole("textbox").count()) {
    await ev.waitForTimeout(800); // the evening screen ignores taps for a short settle time after it changes (ghost-tap guard)
    const skipRes = ev.waitForResponse((r) => r.url().includes("/api/evening/skip")).catch(() => null);
    await evBtn("Rough day, skip").click();
    const sr = await skipRes;
    const ok = await ev.getByText("Rough day noted.", { exact: false }).waitFor({ timeout: 8000 }).then(() => true, () => false);
    if (!ok) {
      // Seen once in a full gates run, never alone: print what the server said, then reload. The saved skip
      // shows the "already" screen, which offers the same wind-down. scripts/evening-screens.mjs owns the skip flow.
      console.log("DIAG skip", sr?.status(), await sr?.text().catch(() => ""), "|", (await ev.locator("body").innerText()).replace(/\s+/g, " "));
      await ev.reload();
    }
  }
  await evBtn("Wind down: 5-minute settle").click();
  await ev.getByText("Five minutes to close the day. The day is done. You can put it down.").waitFor();
  check("evening: wind-down is the 5 min meditation", (await ev.getByRole("radio", { name: "5 min wind-down" }).getAttribute("aria-checked")) === "true");
  for (const theme of ["dark", "light"]) {
    await ev.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(ev, { path: `${OUT}/calm-trigger-evening-winddown-${theme}.png` });
  }
  await evBtn("Start").click();
  await ev.waitForTimeout(1600);
  await evBtn("Done").click();
  await evBtn("Skip").click();
  await waitLogs(2);
  check("evening: logged as wind_down_5 with trigger evening", logs[1]?.variant === "wind_down_5" && logs[1]?.trigger === "evening" && logs[1]?.duration_seconds >= 1, JSON.stringify(logs[1]));
  await evCtx.close();
}

// ---- 9.2.6 hard thread: the 90 s reset before a focus block.
const f = await (await page.request.get(BASE + "/api/focus")).json();
const all = [...f.focus, ...f.others];
const hard = all.find((t) => t.status === "stalled" || t.rating === "stuck");
const easy = all.find((t) => t.status !== "stalled" && t.rating !== "stuck");
check("seed has a stuck thread and a thread that is not stuck", !!hard && !!easy);
if (hard && easy) {
  await page.goto(`${BASE}/#focus/start/${easy.id}`);
  await page.getByRole("heading", { name: easy.name }).waitFor();
  check("focus: no reset offer on a thread that is not stuck", (await page.getByRole("button", { name: "90 s reset first" }).count()) === 0);
  await page.goto(`${BASE}/?r=1#focus/start/${hard.id}`);
  await page.getByRole("heading", { name: hard.name }).waitFor();
  check("focus: a stuck thread offers the 90 s reset", await btn("90 s reset first").isVisible());
  await shot("focus-offer");
  await btn("90 s reset first").click();
  await page.getByText("A short reset before you go back in. Follow the circle and the words.").waitFor();
  await calmBtn("Start").click();
  await page.clock.fastForward(91_000);
  await page.getByText("Finished.").waitFor();
  await calmBtn("Skip").click();
  await waitLogs(3);
  check("focus: reset logged with trigger hard_thread", logs[2]?.variant === "reset_90" && logs[2]?.trigger === "hard_thread", JSON.stringify(logs[2]));
  check("focus: back on the start screen after the reset", await page.getByRole("heading", { name: hard.name }).isVisible());
}

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `calm-triggers: ${failed} failed` : "calm-triggers: all passed");
if (failed) process.exitCode = 1;
