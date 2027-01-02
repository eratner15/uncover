import { auditedShot } from "./state-audit.mjs";
// "What success looks like" walk-through (M9 item 1). Needs a finished First Uncover (run after scripts/screens.mjs).
// Local dev has no model key, so the draft is the plain draft from his words. 390 x 844, dark and light.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/northstar-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "/tmp/northstar-check";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", serviceWorkers: "block" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const posts = [];
page.on("request", (r) => { if (r.method() === "POST") posts.push({ url: r.url(), body: r.postData() ?? "" }); });
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  (${detail})`}`); if (!ok) failed++; };
const shot = async (name) => {
  await page.waitForTimeout(300);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(page, { path: `${OUT}/northstar-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const heading = (name) => page.getByRole("heading", { name, exact: true });

// Start clean (an earlier run may have saved some).
await page.goto(BASE + "/#uncover");
const door = page.getByRole("button", { name: /^What success looks like/ });
await door.waitFor();
check("Uncover home has the door", true);
await door.click();
const first = heading("In 12 months, what does a win look like at LCS?");
const savedView = heading("Your north stars.");
await first.or(savedView).waitFor();
if (await savedView.isVisible()) await btn("Change them").click();
await first.waitFor();
check("one prompt per screen, LCS first", true);
check("says the words are not saved", await page.getByText("They are not saved.", { exact: false }).isVisible());
await page.getByRole("textbox").fill("Research.levincap.com has 200 paying readers. The Desk runs without me.");
check("no sideways scroll", !(await overflow()));
await shot("ask");
await btn("Next").click();
await heading("In 12 months, what does a win look like at Cafecito?").waitFor();
await page.getByRole("textbox").fill("Portico has 5 paying RIAs.");
await btn("Next").click();
await heading("In 12 months, what does a win look like in joy and revenue?").waitFor();
await btn("Skip").click();
await heading("What would you want to stop feeling?").waitFor();
await page.getByRole("textbox").fill("Wired at night.");
await btn("Next").click();

await heading("Your north stars. Edit them.").waitFor();
const rows = page.getByRole("textbox", { name: /^North star \d$/ });
check("plain draft: one statement per answer", (await rows.count()) === 3, String(await rows.count()));
check("the draft keeps his words", /Portico has 5 paying RIAs/.test(await rows.nth(1).inputValue()));
await rows.nth(2).fill("Finish the workday calm, not wired.");
await btn("Add one").click();
await page.getByRole("textbox", { name: "North star 4" }).fill("Ship one thing every month.");
await page.getByRole("button", { name: "Remove" }).nth(0).click();
check("remove and add work", (await page.getByRole("textbox", { name: /^North star \d$/ }).count()) === 3);
await shot("edit");
await btn("Save my north stars").click();
await heading("Your north stars.").waitFor();
const items = await page.locator("ol li").allInnerTexts();
check("saved: three north stars", items.length === 3 && items[0] === "Cafecito in 12 months: Portico has 5 paying RIAs.", JSON.stringify(items));
check("raw answers only went to the draft call", posts.filter((p) => /Wired at night/.test(p.body)).every((p) => p.url.endsWith("/api/northstar/draft")));
await shot("saved");
await btn("Done").click();
await page.waitForTimeout(400);
check("Done goes back to Uncover", (await page.evaluate(() => location.hash)) === "#uncover");
await page.getByText("Cafecito in 12 months: Portico has 5 paying RIAs.").waitFor();
check("the door shows the first north star", true);

// Crisis words in a prompt show the 988 care card; nothing is drafted.
await page.goto(BASE + "/?c=1#northstar");
await heading("Your north stars.").waitFor();
await btn("Change them").click();
await page.getByRole("textbox").fill("Honestly I want to end my life");
const before = posts.length;
await btn("Next").click();
await page.getByText("I am glad you told me.").waitFor();
check("crisis words show the care card", true);
check("crisis: nothing sent", posts.length === before);

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `northstar-check: ${failed} failed` : "northstar-check: all passed");
if (failed) process.exitCode = 1;
