import { auditedShot, auditBoth } from "./state-audit.mjs";
// Idea inbox walk-through (M10 item 2). Needs a finished First Uncover (run after scripts/screens.mjs).
// Seeds test ideas in the local D1 (one fresh, three past the 72-hour cooling), then: list, cooling, score,
// one in, one out, a new thread, add to a thread, the shiny-object mirror, park and kill. 390 x 844, dark and light.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/ideas-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { sql } from "./local-fixture.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "/tmp/ideas-check";
mkdirSync(OUT, { recursive: true });

const P = "Ideas check:";
const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
const until = (h) => new Date(Date.now() - h * 3600000 + 72 * 3600000).toISOString();
sql(`DELETE FROM idea_inbox WHERE idea LIKE '${P}%'`);
const seed = [["a weekly LCS chart pack", 100], ["a newsletter tool for Cafecito", 90], ["charts on the research page", 80], ["a golf swing app", 3]];
for (const [t, h] of seed) sql(`INSERT INTO idea_inbox (idea, captured_at, cooling_until) VALUES ('${P} ${t}', '${ago(h)}', '${until(h)}')`);

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", serviceWorkers: "block" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  (${detail})`}`); if (!ok) failed++; };
const shot = async (name) => {
  await page.waitForTimeout(300);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(page, { path: `${OUT}/ideas-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const heading = (name) => page.getByRole("heading", { name, exact: true });
const card = (t) => page.getByRole("button", { name: new RegExp(`^${P} ${t}`) });
const toList = async () => { await btn("Back to ideas").click(); await heading("Idea inbox").waitFor(); };
const rate = async (vals) => {
  const qs = ["How well does it fit your north stars?", "How big is it?", "How much energy does it give you?", "How much does it overlap an open thread?"];
  for (let i = 0; i < 4; i++) await page.getByRole("radiogroup", { name: qs[i] }).getByRole("radio").nth(vals[i] - 1).click();
  await auditBoth(page, "ideas-score-filled");
  await btn("Save the score").click();
};

// The Uncover door with a count line.
await page.goto(BASE + "/#uncover");
const door = page.getByRole("button", { name: /^Idea inbox/ });
await door.waitFor();
await page.getByText(/\d+ ideas?, \d+ ready to score/).waitFor();
check("Uncover home has the door with a count line", true);
await door.click();
await heading("Idea inbox").waitFor();
const names = await page.getByRole("button", { name: new RegExp(`^${P}`) }).allInnerTexts();
check("newest first", /golf swing/.test(names[0] ?? "") && /weekly LCS chart pack/.test(names[3] ?? ""), JSON.stringify(names));
check("shows how long each has cooled", await card("a weekly LCS chart pack").getByText("Cooled 4 days").isVisible());
check("no sideways scroll (list)", !(await overflow()));
await shot("list");

// A fresh idea cools: no score yet.
await card("a golf swing app").click();
await page.getByText(/^Cooling\. Ready on [A-Z][a-z]+day at \d/).waitFor();
check("fresh idea shows Cooling. Ready on <day>", true);
check("no score while it cools", (await page.getByRole("button", { name: /^Score it/ }).count()) === 0);
await shot("cooling");
await toList();

// Score, then a crisis name stops, then a real new thread (with one in, one out when at the cap).
await card("a weekly LCS chart pack").click();
await btn("Score it (4 taps)").click();
await heading("Score this idea.").waitFor();
check("no sideways scroll (score)", !(await overflow()));
await shot("score");
await rate([5, 2, 4, 1]);
await page.getByText("Score 18 of 20. It passes. It can become a thread.").waitFor();
await auditBoth(page, "ideas-score-passed");
check("score saves and passes", true);
await btn("Make it a thread").click();
await heading("Make it a thread.").waitFor();
await page.getByRole("textbox", { name: "Thread name" }).fill("I want to end my life");
await page.getByRole("radio", { name: "LCS", exact: true }).click();
const oneOut = await page.getByText("One in, one out").isVisible();
if (oneOut) {
  await page.getByRole("radiogroup", { name: /Your active 7 is full/ }).getByRole("radio").first().click();
  await page.getByRole("radio", { name: "Park it" }).click();
}
await btn("Make the thread").click();
await page.getByText("I am glad you told me.").waitFor();
await auditBoth(page, "ideas-care");
check("crisis words in the name show the care card", true);
const open = (await (await page.request.get(BASE + "/api/ideas")).json()).active_threads;
check("one in, one out shows only when the active 7 is full", oneOut === open >= 7, `active ${open}, shown ${oneOut}`);
await page.goto(BASE + "/?c=2#ideas/uncover");
await heading("Idea inbox").waitFor();
await card("a weekly LCS chart pack").click();
await btn("Make it a thread").click();
await heading("Make it a thread.").waitFor();
await page.getByRole("textbox", { name: "Thread name" }).fill("LCS chart pack");
await page.getByRole("radio", { name: "LCS", exact: true }).click();
if (oneOut) {
  await btn("Make the thread").click();
  await page.getByText("Pick one thread to close, and what happens to it.").waitFor();
  check("at the cap: refuses without one out", true);
  await page.getByRole("radiogroup", { name: /Your active 7 is full/ }).getByRole("radio").first().click();
  await page.getByRole("radio", { name: "Park it" }).click();
}
check("no sideways scroll (promote)", !(await overflow()));
await shot("promote");
await btn("Make the thread").click();
await heading("New thread.").waitFor();
check("idea becomes a thread", await page.getByText(/^LCS chart pack is now a thread in your active 7\./).isVisible());
const t = sql(`SELECT t.status, i.outcome FROM idea_inbox i JOIN threads t ON t.id = i.thread_id WHERE i.idea = '${P} a weekly LCS chart pack'`)[0];
check("outcome promoted, thread active", t?.status === "active" && t?.outcome === "promoted", JSON.stringify(t));
const afterList = await (await page.request.get(BASE + "/api/ideas")).json();
const after = afterList.active_threads;
check("the active 7 stays full when one went out", oneOut ? after === open : after === open + 1, `${open} -> ${after}`);
check("the new thread is in the active 7", afterList.seven.some((x) => x.name === "LCS chart pack"));
await shot("promoted");
await toList();

// High overlap: add it to a thread.
await card("charts on the research page").click();
await btn("Score it (4 taps)").click();
await rate([4, 1, 4, 5]);
await page.getByText(/It overlaps an open thread\. Add it to that thread\./).waitFor();
await btn("Add it to a thread").click();
await heading("Which thread does it belong to?").waitFor();
await auditBoth(page, "ideas-choose-thread");
await page.locator("button.btn.opt").first().click();
await heading("Added.").waitFor();
await auditBoth(page, "ideas-added");
check("high overlap adds it to a thread", true);
await toList();

// Shiny-object mirror: the 3rd open in a week.
for (let i = 0; i < 2; i++) { await card("a newsletter tool for Cafecito").click(); await toList(); }
await card("a newsletter tool for Cafecito").click();
await heading("Is this idea calling you because it is better, or because it is new?").waitFor();
check("3rd open in a week shows the mirror", await page.getByText("You opened this idea 3 times this week.").isVisible());
check("no sideways scroll (mirror)", !(await overflow()));
await shot("mirror");
await btn("It is new. Park it").click();
await heading("Parked.").waitFor();
await auditBoth(page, "ideas-parked");
check("park from the mirror is one tap", true);
await toList();
check("parked ideas show under Parked", await page.getByText(/^Parked \(\d+\)$/).isVisible());

// Kill is one tap.
await card("a golf swing app").click();
await btn("Kill it").click();
await heading("Killed.").waitFor();
await auditBoth(page, "ideas-killed");
const k = sql(`SELECT outcome FROM idea_inbox WHERE idea = '${P} a golf swing app'`)[0];
check("kill is one tap", k?.outcome === "killed", JSON.stringify(k));
await btn("Close").click();
await page.waitForTimeout(300);
check("Close goes back to Uncover", (await page.evaluate(() => location.hash)) === "#uncover");

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `ideas-check: ${failed} failed` : "ideas-check: all passed");
if (failed) process.exitCode = 1;
