import { auditedShot } from "./state-audit.mjs";
// Thought record walk-through (M4 item 6). Timed: under 60 s. Local dev has no model key, so the draft is the plain
// path (his words in "What happened"; he writes the thought, picks the feeling and traps, writes the balanced thought).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/thought-check.mjs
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
    await auditedShot(page, { path: `${OUT}/thought-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(400);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const body = () => page.locator("body").innerText();

const t0 = Date.now();
await page.goto(BASE + "/#thought/coach");
await page.getByRole("heading", { name: "Write the thought down." }).waitFor();
await settle();
check("no sideways scroll on step 1", !(await overflow()));
await shot("tell");
await page.getByRole("textbox", { name: "What happened, and what went through your head?" }).fill("My boss moved our 1:1 to Friday.");
await page.getByRole("button", { name: "Draft it" }).click();

await page.getByRole("heading", { name: "Check the draft." }).waitFor();
await settle();
check("his words fill What happened", (await page.getByRole("textbox", { name: "What happened" }).inputValue()) === "My boss moved our 1:1 to Friday.");
await page.getByRole("button", { name: "Next" }).click();
check("asks for the thought", /Fill in what happened and the thought/.test(await body()));
await page.getByRole("textbox", { name: "The thought" }).fill("He is going to let me go.");
await page.getByRole("radiogroup", { name: "The feeling" }).getByRole("radio", { name: "Anxious" }).click();
await page.getByRole("radiogroup", { name: "How strong before" }).getByRole("radio", { name: "8", exact: true }).click();
const trap = page.locator("[data-trap='catastrophizing']");
await trap.click();
await page.locator("[data-trap='mind_reading']").click();
check("traps toggle on", (await trap.getAttribute("aria-pressed")) === "true");
await page.locator("[data-trap='mind_reading']").click();
check("traps toggle off", (await page.locator("[data-trap='mind_reading']").getAttribute("aria-pressed")) === "false");
check("no sideways scroll on step 2", !(await overflow()));
await shot("check");
await page.getByRole("button", { name: "Next" }).click();

await page.getByRole("heading", { name: "A more balanced thought." }).waitFor();
await settle();
check("shows the thought being balanced", /He is going to let me go/.test(await body()));
await page.getByRole("button", { name: "Save it" }).click();
check("asks for a balanced thought", /Write one balanced thought first/.test(await body()));
await page.getByRole("textbox", { name: "Balanced thought" }).fill("A moved meeting is common. I do not know why yet. I can ask.");
await page.getByRole("radiogroup", { name: "How strong after" }).getByRole("radio", { name: "4", exact: true }).click();
check("no sideways scroll on step 3", !(await overflow()));
await shot("balance");
await page.getByRole("button", { name: "Save it" }).click();

await page.getByRole("heading", { name: "Written down." }).waitFor();
const seconds = (Date.now() - t0) / 1000;
check("under 60 seconds", seconds < 60, `${seconds}s`);
await settle();
const done = await body();
check("the change in plain words", /Down from 8 to 4/.test(done));
check("names the trap he spotted", /Worst case/.test(done));
check("offers a calm protocol", /Breathe for 2 minutes/.test(done));
check("says plainly when it was not stored (no key in local dev)", /Not stored/.test(done));
check("no score, percent or streak", !/%|score|streak|points/i.test(done));
check("therapist line once", (done.match(/therapist/g) ?? []).length === 1);
check("only the app's own API was called", posts.every((u) => u.startsWith(BASE + "/api/thought")), posts.join(" "));
await shot("done");

// Crisis words show care and store nothing.
await page.goto(BASE + "/?fresh=1#thought");
await page.getByRole("heading", { name: "Write the thought down." }).waitFor();
await page.getByRole("textbox", { name: "What happened, and what went through your head?" }).fill("I want to end my life");
await page.getByRole("button", { name: "Draft it" }).click();
await page.getByText(/988/).first().waitFor();
check("crisis words show 988 care", true);

await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log(`thought: all passed (${Math.round(seconds)} s)`);
