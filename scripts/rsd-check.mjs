import { auditedShot } from "./state-audit.mjs";
// RSD reframe walk-through (M4 item 7). Timed: under 60 s. Local dev has no model key, so the draft is the plain path
// (his words in "What was said or done"; he writes the story and picks a reading).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/rsd-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const posts = [];
page.on("request", (r) => { if (r.method() === "POST") posts.push(r.url()); });
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/rsd-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(400);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const body = () => page.locator("body").innerText();

// The coach quick start "That stung" opens the reframe, not a chat.
await page.goto(BASE + "/#coach");
await page.getByRole("button", { name: "That stung" }).click();
await page.getByRole("heading", { name: "That stung." }).waitFor();
check("the coach quick start opens the reframe", (await page.evaluate(() => location.hash)) === "#rsd/coach");

const t0 = Date.now();
await settle();
check("no sideways scroll on step 1", !(await overflow()));
await page.getByRole("textbox", { name: "What was said or done?" }).fill("In the review Dana said my deck was not ready.");
await page.getByRole("button", { name: "Look at it" }).click();
await settle();
check("asks for the sting first and keeps the text", /Pick how much it stings first/.test(await body()) && (await page.getByRole("textbox", { name: "What was said or done?" }).inputValue()).length > 0);
await page.getByRole("radiogroup", { name: "How much it stings" }).getByRole("radio", { name: "8", exact: true }).click();
await shot("tell");
await page.getByRole("button", { name: "Look at it" }).click();

await page.getByRole("heading", { name: "Fact, story, kinder read." }).waitFor();
await settle();
check("his words fill the fact", /Dana said my deck was not ready/.test(await page.getByRole("textbox", { name: "What was said or done" }).inputValue()));
await page.getByRole("textbox", { name: "What it seems to mean" }).fill("She thinks I am sloppy.");
await page.getByRole("button", { name: "Next" }).click();
check("asks for a reading", /Pick a reading, or write your own/.test(await body()));
const readings = page.getByRole("radiogroup", { name: "Generous readings" }).getByRole("radio");
check("four realistic readings", (await readings.count()) === 4);
await readings.nth(1).click();
check("picking a reading fills the box", /about the work, not about me/.test(await page.getByRole("textbox", { name: "Most generous reading" }).inputValue()));
check("no sideways scroll on step 2", !(await overflow()));
await shot("read");
await page.getByRole("button", { name: "Next" }).click();

await page.getByRole("heading", { name: "One action, or no action." }).waitFor();
await settle();
check("no action comes first", (await page.getByRole("radiogroup", { name: "Your action" }).getByRole("radio").first().innerText()) === "No action. Let it pass.");
check("says he sends any reply himself", /you write and send it yourself/.test(await body()));
await page.getByRole("radio", { name: "No action. Let it pass." }).click();
await page.getByRole("radiogroup", { name: "Sting after" }).getByRole("radio", { name: "5", exact: true }).click();
check("no sideways scroll on step 3", !(await overflow()));
await shot("act");
await page.getByRole("button", { name: "Done" }).click();

await page.getByRole("heading", { name: "You let it pass." }).waitFor();
const seconds = (Date.now() - t0) / 1000;
check("under 60 seconds", seconds < 60, `${seconds}s`);
await settle();
const done = await body();
check("the sting in plain words", /The sting went from 8 to 5/.test(done));
check("no score, percent or streak", !/%|score|streak|points/i.test(done));
check("therapist line once", (done.match(/therapist/g) ?? []).length === 1);
check("only the app's own API was called", posts.every((u) => u.startsWith(BASE + "/api/rsd")), posts.join(" "));
await shot("done");
// M7 item 3 (section 9.2.3): the done screen offers 4-7-8; it opens the breath with no chips, logged as trigger rsd.
await page.getByRole("button", { name: "Calm the sting: 4-7-8 breath (1 min)" }).click();
await page.getByText("In for 4. Hold for 7. Out slowly for 8.").waitFor();
check("4-7-8 offer opens the 4-7-8 breath only", (await page.locator(".uc-calm__chips").isHidden()) && (await page.locator(".uc-calm__more").isHidden()));
const calmLog = page.waitForRequest((r) => r.url().endsWith("/api/calm/sessions"));
await page.getByRole("button", { name: "Okay", exact: true }).click();
await page.getByRole("button", { name: "Done", exact: true }).click();
await page.getByRole("button", { name: "Skip", exact: true }).click();
const calmBody = JSON.parse((await calmLog).postData() ?? "{}");
check("4-7-8 logged with trigger rsd", calmBody.protocol === "4-7-8" && calmBody.trigger === "rsd", JSON.stringify(calmBody));

await page.goto(BASE + "/?fresh=1#rsd");
await page.getByRole("heading", { name: "That stung." }).waitFor();
await page.getByRole("textbox", { name: "What was said or done?" }).fill("Everyone would be better off without me");
await page.getByRole("button", { name: "Look at it" }).click();
await page.getByText(/988/).first().waitFor();
check("crisis words show 988 care", true);

await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log(`rsd: all passed (${Math.round(seconds)} s)`);
