import { auditedShot } from "./state-audit.mjs";
// Check the facts + opposite action walk-through (M4 item 5). Timed: under 60 s. Local dev has no model key,
// so the draft is the plain path (his words in Story, he sorts them).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/facts-check.mjs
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
    await auditedShot(page, { path: `${OUT}/facts-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(400);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const body = () => page.locator("body").innerText();

// Entry from the Snap kit's last screen is a link to #facts/snap.
const t0 = Date.now();
await page.goto(BASE + "/#facts/snap");
await page.getByRole("heading", { name: "Check the facts." }).waitFor();
await settle();
check("no sideways scroll on step 1", !(await overflow()));
await page.getByRole("button", { name: "Next" }).click();
check("asks for the feeling first", /Pick the feeling first/.test(await body()));
await page.getByRole("radiogroup", { name: "What do you feel" }).getByRole("radio", { name: "Angry" }).click();
await page.getByRole("radiogroup", { name: "How strong before" }).getByRole("radio", { name: "8", exact: true }).click();
check("one feeling at a time", (await page.locator("[role=radiogroup][aria-label='What do you feel'] [aria-checked=true]").count()) === 1);
await shot("feel");
await page.getByRole("button", { name: "Next" }).click();

await page.getByRole("heading", { name: "What happened?" }).waitFor();
await page.getByRole("textbox", { name: "What happened?" }).fill("Sam did not answer my text for 3 hours. He ignores me on purpose.");
await page.getByRole("button", { name: "Sort it" }).click();

await page.getByRole("heading", { name: "Facts or story?" }).waitFor();
await settle();
const story = await page.getByRole("textbox", { name: "Story" }).inputValue();
check("without a model his words go in Story", /Sam did not answer/.test(story) && /ignores me/.test(story), story);
await page.getByRole("textbox", { name: "Facts" }).fill("Sam did not answer my text for 3 hours.");
await page.getByRole("textbox", { name: "Story" }).fill("He ignores me on purpose.");
await page.getByRole("button", { name: "Next" }).click();
check("he decides if it fits", /You decide, not the coach/.test(await body()));
await page.getByRole("radio", { name: /Partly/ }).click();
check("no sideways scroll on step 3", !(await overflow()));
await shot("sort");
await page.getByRole("button", { name: "Next" }).click();

await page.getByRole("heading", { name: "Act opposite to the urge." }).waitFor();
await settle();
const actions = await page.locator("[data-line]").allInnerTexts();
check("opposite actions for anger", actions.length >= 3 && actions.some((a) => /softer/.test(a)), JSON.stringify(actions));
await page.locator("[data-line='2']").click();
check("picking an action fills the box", (await page.getByRole("textbox", { name: "Your action" }).inputValue()) === actions[2]);
await page.getByRole("radiogroup", { name: "How strong after" }).getByRole("radio", { name: "5", exact: true }).click();
check("no sideways scroll on step 4", !(await overflow()));
await shot("act");
await page.getByRole("button", { name: "Done" }).click();

await page.getByRole("heading", { name: "You checked it." }).waitFor();
const seconds = (Date.now() - t0) / 1000;
check("under 60 seconds", seconds < 60, `${seconds}s`);
await settle();
const done = await body();
check("the change in plain words", /Down from 8 to 5/.test(done));
check("no score, percent or streak", !/%|score|streak|points/i.test(done));
check("anger offers the Snap kit", /Open the Snap kit/.test(done));
check("therapist line once", (done.match(/therapist/g) ?? []).length === 1);
check("only the app's own API was called", posts.every((u) => u.startsWith(BASE + "/api/facts")), posts.join(" "));
await shot("done");

// The Snap kit links here.
const snapSrc = await (await fetch(BASE + "/js/app.js")).text().catch(() => "");
check("the Snap kit links to #facts/snap", snapSrc.includes("#facts/snap"));

// Crisis words show care and store nothing.
// A full load (not a hash change after Home), so a slow Home boot cannot race the screen.
await page.goto(BASE + "/?fresh=1#facts");
await page.getByRole("heading", { name: "Check the facts." }).waitFor();
await page.getByRole("radio", { name: "Sad" }).click();
await page.getByRole("radio", { name: "9", exact: true }).click();
await page.getByRole("button", { name: "Next" }).click();
await page.getByRole("textbox", { name: "What happened?" }).fill("I want to kill myself");
await page.getByRole("button", { name: "Sort it" }).click();
await page.getByText(/988/).first().waitFor();
check("crisis words show 988 care", true);

await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log(`facts: all passed (${Math.round(seconds)} s)`);
