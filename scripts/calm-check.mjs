import { auditedShot } from "./state-audit.mjs";
// Calm layer v2 walk-through (M7). Runs on /breathe (no First Uncover needed). 390 x 844, dark and light.
// Checks: the "other calm tool" row, grounding 5-4-3-2-1, each guided meditation (clock fast-forwarded), the voice
// toggle, the four calm cards, 5 Whys words never sent, crisis words show the 988 card, and one log row per tool.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/calm-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "/tmp/calm-check";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), reducedMotion: "reduce", serviceWorkers: "block" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource/.test(m.text()) && errors.push(m.text()));
const logs = [];
const posts = [];
page.on("request", (r) => {
  if (r.method() !== "POST") return;
  posts.push(r.postData() ?? "");
  if (r.url().endsWith("/api/calm/sessions")) logs.push(JSON.parse(r.postData() ?? "{}"));
});
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  (${detail})`}`); if (!ok) failed++; };
const shot = async (name) => {
  await page.waitForTimeout(250);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(page, { path: `${OUT}/calm-${name}-${theme}.png` });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const heading = (name) => page.getByRole("heading", { name, exact: true });
const waitLogs = async (n) => { for (let i = 0; i < 40 && logs.length < n; i++) await page.waitForTimeout(100); };
// /breathe returns to /?back after a tool closes; stop that so each step starts clean.
const open = async (q) => {
  await page.waitForTimeout(300); // let the back navigation of the last tool finish
  const url = `${BASE}/breathe?${q}&back=/breathe%3Fp%3Dnone`;
  try { await page.goto(url); } catch { await page.waitForTimeout(500); await page.goto(url); }
};

await page.clock.install();

// 1. The breathe screen offers the other tools before the breath starts.
await open("p=box");
await page.getByText("Or try another calm tool").waitFor();
check("breathe screen shows the other calm tools", await btn("Grounding").isVisible() && await btn("Meditate").isVisible() && await btn("Cards").isVisible());
check("no horizontal scroll on breathe", !(await overflow()));
await shot("breathe-more");

// 2. Grounding 5-4-3-2-1 from that row, with mood before and after.
await btn("Grounding").click();
await heading("Ground 5-4-3-2-1").waitFor();
await shot("ground-ready");
await btn("Okay").click();
for (const [sense, n] of [["See", 5], ["Touch", 4], ["Hear", 3], ["Smell", 2], ["Taste", 1]]) {
  const tap = page.getByRole("button", { name: new RegExp(`^${sense}: tap once`) });
  await tap.waitFor();
  if (sense === "See") { await tap.click(); await tap.click(); await shot("ground-see"); for (let i = 2; i < n; i++) await tap.click(); }
  else for (let i = 0; i < n; i++) await tap.click();
  await page.clock.runFor(500);
}
await heading("You are here.").waitFor();
await shot("ground-done");
await btn("Good").click();
await waitLogs(1);
check("grounding logged once with mood", logs.length === 1 && logs[0].protocol === "grounding_54321" && logs[0].mood_before === 3 && logs[0].mood_after === 4, JSON.stringify(logs));

// 3. Meditations: each one runs to the end on a fast clock; cues change; the voice toggle is off by default.
for (const [q, id, cue, secs] of [["settle", "settle_3", "Feel where your body touches the chair or the floor.", 180], ["reset", "reset_90", "Feel your feet on the floor.", 90], ["winddown", "wind_down_5", "The day is over. Nothing more needs to happen tonight.", 300]]) {
  const before = logs.length;
  await open(`p=${q}`);
  await btn("Start").waitFor();
  if (id === "settle_3") {
    check("voice guide is off by default", (await page.getByRole("button", { name: /^Voice guide/ }).getAttribute("aria-pressed")) === "false");
    await page.getByRole("button", { name: /^Voice guide/ }).click();
    check("voice guide toggles on", (await page.getByRole("button", { name: /^Voice guide/ }).getAttribute("aria-pressed")) === "true");
    await page.getByRole("button", { name: /^Voice guide/ }).click();
    check("three meditation chips", (await page.getByRole("radio").count()) === 3);
    await shot("meditate-ready");
  }
  await btn("Start").click();
  const at = { settle_3: 46, reset_90: 26, wind_down_5: 36 }[id];
  await page.clock.fastForward(at * 1000);
  const seen = (loc) => loc.waitFor({ timeout: 3000 }).then(() => true, () => false);
  check(`${id}: cue at ${at} s`, await seen(page.getByText(cue)));
  check(`${id}: time left shows`, await seen(page.getByText(/^\d:\d\d left$/)));
  if (id === "settle_3") await shot("meditate-running");
  await page.clock.fastForward((secs - at + 1) * 1000);
  await page.getByText("Finished.").waitFor();
  await btn("Skip").click();
  await waitLogs(before + 1);
  const l = logs[logs.length - 1];
  check(`${id}: logged as a meditation with its variant`, logs.length === before + 1 && l.protocol === "meditation" && l.variant === id && l.duration_seconds >= secs - 1, JSON.stringify(l));
}

// 4. Cards list and Decision Pause.
let before = logs.length;
await open("p=cards");
await heading("Calm cards").waitFor();
check("four cards", (await page.locator(".uc-calm__card").count()) === 4);
check("no horizontal scroll on cards", !(await overflow()));
await shot("cards");
await page.getByRole("button", { name: /^Decision Pause/ }).click();
await btn("I noticed it").click();
await btn("Rushed").click();
await shot("pause-choose");
await btn("Wait 10 minutes").click();
await heading("You chose: wait 10 minutes.").waitFor();
await btn("Done").click();
await waitLogs(before + 1);
check("Decision Pause logged as a card, no feeling sent", logs.length === before + 1 && logs.at(-1).variant === "decision_pause" && !posts.some((p) => p.includes("Rushed")));

// 5. Energy Audit: the lowest area gets one action.
before = logs.length;
await open("p=energy_audit");
check("See what helps waits for all four areas", await btn("See what helps").isDisabled());
for (const [area, v] of [["Mind", 4], ["Body", 2], ["Heart", 3], ["People", 5]]) await page.getByRole("radio", { name: `${area} ${v}`, exact: true }).click();
await shot("energy");
await btn("See what helps").click();
await heading("Lowest: Body.").waitFor();
check("Energy Audit names one action", await page.getByText("Drink a glass of water and walk for 2 minutes.").isVisible());
await btn("Done").click();
await waitLogs(before + 1);
check("Energy Audit logged, levels not sent", logs.at(-1)?.variant === "energy_audit" && !posts.some((p) => /"mind"|"body":/.test(p)));

// 6. Body Scan: 8 taps.
before = logs.length;
await open("p=body_scan");
await heading("Forehead and eyes").waitFor();
await shot("bodyscan");
for (let i = 0; i < 7; i++) await btn("Soft now. Next").click();
await btn("Soft now. Finish").click();
await heading("Body scan done.").waitFor();
await btn("Done").click();
await waitLogs(before + 1);
check("Body Scan logged", logs.at(-1)?.variant === "body_scan");

// 7. 5 Whys: words stay on the phone; stop early at the root.
before = logs.length;
await open("p=whys");
await heading("What is bothering you? One line.").waitFor();
await page.getByRole("textbox").fill("PRIVATE-WHY-1 Portico is late again");
await btn("Next").click();
await heading('Why does "PRIVATE-WHY-1 Portico is late again" matter to you?').waitFor();
await page.getByRole("textbox").fill("PRIVATE-WHY-2 I told two RIAs it would ship");
await btn("Next").click();
check("That is the root shows from round 2", await btn("That is the root").isVisible());
await page.getByRole("textbox").fill("PRIVATE-WHY-3 I fear they think I do not finish");
await shot("whys");
await btn("That is the root").click();
await heading("The root, in your words:").waitFor();
check("root shows his last answer", await page.getByText("PRIVATE-WHY-3 I fear they think I do not finish").isVisible());
await shot("whys-root");
await page.getByRole("textbox").fill("PRIVATE-STEP email one RIA a date");
await btn("Done").click();
await waitLogs(before + 1);
check("5 Whys logged as a card", logs.at(-1)?.variant === "five_whys");
check("5 Whys words never sent", !posts.some((p) => p.includes("PRIVATE-")));

// 8. Crisis words in 5 Whys show the 988 card and nothing is logged.
before = logs.length;
await open("p=whys");
await page.getByRole("textbox").fill("I want to kill myself");
await btn("Next").click();
check("crisis words show the 988 care card", await page.getByText("I am glad you told me.").isVisible());
check("988 links", await page.getByRole("link", { name: "Call 988" }).isVisible() && await page.getByRole("link", { name: "Text 988" }).isVisible());
await shot("whys-care");
check("no Next past the care card", (await page.getByRole("button", { name: "Next", exact: true }).count()) === 0);
await btn("Close").click();
await page.waitForTimeout(400);
check("crisis: nothing logged and no words sent", logs.length === before && !posts.some((p) => p.includes("kill myself")));

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `calm-check: ${failed} failed` : "calm-check: all passed");
if (failed) process.exitCode = 1;
