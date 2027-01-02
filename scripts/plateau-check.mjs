import { auditedShot } from "./state-audit.mjs";
// Plateau detector walk-through (M5 item 2). Local dev has no real weeks of use, so the review's plateau is mocked;
// Home's rest line is mocked too, and "End it now" runs on the real API. Run after the earlier walk-throughs.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/plateau-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", serviceWorkers: "block" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/plateau-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const body = () => page.locator("body").innerText();
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

const PLATEAU = {
  state: "plateau", ask: true, choice: null, rest_until: null,
  line: "You used the app steadily for 3 weeks, but the benefit is flat.",
  signals: ["Calm breaks did not lift your mood more.", "Switches did not get more on time.", "No thread closed."],
  proposal: {
    change: "I think the same calm break every time has gone flat. Rotate the protocol: grounding or the 4-7-8 instead of the usual one.",
    rest: "Take a rest week: no evening ping and no switch pings for 7 days. Nothing is lost. Everything still works when you open it.",
  },
};
const real = await (await fetch(BASE + "/api/review")).json();
const read = { observations: ["I think a.", "I think b.", "I think it is time for a change or a rest."], experiment: null, notebook: "" };
await page.route("**/api/review", (r) => r.request().method() === "GET" ? r.fulfill({ json: { ...real, done: false, triage: [], read, plateau: PLATEAU } }) : r.fallback());
let donePost = null;
await page.route("**/api/review/done", (r) => { donePost = JSON.parse(r.request().postData() ?? "{}"); return r.fulfill({ json: { ok: true, experiment_id: null, cut: [], playbook_rule_id: null, plateau: donePost.plateau ?? null, skill: { started: null, graduated: null } } }); });

await page.goto(BASE + "/#review");
await page.getByRole("heading", { name: "Your week" }).waitFor();
await page.waitForTimeout(400);
const card = page.locator("[data-plateau]");
check("step 1 shows the plateau card", await card.isVisible());
check("says it plainly", (await card.innerText()).includes(PLATEAU.line));
check("lists what stayed flat", (await card.innerText()).includes("No thread closed."));
check("no shame or streak words", !/streak|in a row|points|lazy|fail/i.test((await card.innerText()).replace("That is not a failure.", "")));
check("no sideways scroll on step 1", !(await overflow()));
await shot("week");
await page.getByRole("button", { name: /^Next/ }).click();
await page.getByRole("heading", { name: "Coach's read" }).waitFor();
await page.getByRole("button", { name: "Next" }).click();
await page.getByRole("heading", { name: "Close the week" }).waitFor();
const group = page.getByRole("radiogroup", { name: "A change or a rest?" });
check("step 4 asks change, rest or keep", (await group.getByRole("radio").count()) === 3);
check("shows the change", (await body()).includes("Rotate the protocol"));
await group.getByRole("radio", { name: "Take a rest week" }).click();
check("no sideways scroll on step 4", !(await overflow()));
await shot("choice");
await page.getByRole("button", { name: "Close the week" }).click();
await page.getByText("Week closed.").waitFor();
check("sends the choice", donePost?.plateau === "rest", JSON.stringify(donePost));
check("says nothing is lost", /Rest week\. No pings for 7 days\. Nothing is lost\./.test(await body()));
await page.unroute("**/api/review");
await page.unroute("**/api/review/done");

// Home: a quiet rest line, and one tap ends it on the real API.
await page.route("**/api/plateau/rest", (r) => r.fulfill({ json: { rest_until: "2026-12-15" } }));
await page.goto(BASE + "/?fresh=1");
await page.getByText(/Rest week until/).waitFor();
check("Home shows the rest line", /Rest week until Tue, Dec 15\. No pings\. Nothing is lost\./.test(await body()));
check("no sideways scroll on Home", !(await overflow()));
await shot("home");
await page.getByRole("button", { name: "End it now" }).click();
await page.getByText("Rest week ended. Pings are back on.").waitFor();
check("ends the rest week", true);
await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("plateau: all passed");
