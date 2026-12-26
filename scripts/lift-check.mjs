import { auditedShot } from "./state-audit.mjs";
// Behavioral activation walk-through (M4 item 8). Timed: under 60 s. Local dev has no ENCRYPTION_KEY, so no mood can
// be read and there is no real offer; the Home card is checked with a mocked offer, then the flow runs on the real API.
// Needs a finished First Uncover (run after scripts/screens.mjs, as in npm run gates).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/lift-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", serviceWorkers: "block" }); // page.route cannot see requests a service worker answers
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const posts = [];
page.on("request", (r) => { if (r.method() === "POST") posts.push({ url: r.url(), body: r.postData() }); });
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/lift-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(400);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const body = () => page.locator("body").innerText();
const card = () => page.getByRole("button", { name: /Two low mornings/ });

// No real offer without a key: Home shows no card.
await page.goto(BASE + "/");
await page.getByText("Today's one thing").waitFor();
await settle();
check("no card without two low mornings", !(await card().isVisible()));

// With an offer (mocked), Home shows the card and it opens the flow.
const real = await (await fetch(BASE + "/api/activation")).json();
await page.route("**/api/activation", (route) => route.request().method() === "GET" ? route.fulfill({ json: { ...real, offer: true } }) : route.fallback());
await page.goto(BASE + "/?fresh=1");
await card().waitFor();
check("the card shows after two low mornings", true);
const t0 = Date.now();
await card().click();
await page.getByRole("heading", { name: "One small thing." }).waitFor();
await settle();
check("says it is a signal, not a failure", /a signal, not a failure/.test(await body()));
const opts = page.getByRole("radiogroup", { name: "Small things" }).getByRole("radio");
check("three options", (await opts.count()) === 3);
check("no work in the options", !/email|inbox|project|task/i.test(await page.getByRole("radiogroup", { name: "Small things" }).innerText()));
check("names the clinician once", ((await body()).match(/clinician/g) ?? []).length === 1);
await page.getByRole("button", { name: "I will do it now" }).click();
check("asks to pick one", /Pick one, or write your own/.test(await body()));
check("no sideways scroll on step 1", !(await overflow()));
await opts.nth(1).click();
await shot("pick");
await page.getByRole("button", { name: "I will do it now" }).click();
await page.getByRole("heading", { name: "Go. 10 minutes." }).waitFor();
await settle();
await shot("go");
await page.getByRole("button", { name: "I did it" }).click();
await page.getByRole("heading", { name: "That counts." }).waitFor();
const seconds = (Date.now() - t0) / 1000;
check("under 60 seconds", seconds < 60, `${seconds}s`);
await settle();
check("no score, percent or streak", !/%|score|streak|points/i.test(await body()));
await shot("done");
await page.unroute("**/api/activation");
const after = await (await fetch(BASE + "/api/activation")).json();
check("today is logged as done", after.today?.status === "done", JSON.stringify(after.today));
check("own words never sent", posts.every((p) => !/"text"/.test(p.body ?? "")));

// An own action: the words stay on the phone; only "own" is sent. Crisis words show care.
await page.goto(BASE + "/?fresh=1#lift");
await page.getByRole("heading", { name: "One small thing." }).waitFor();
await page.getByRole("textbox", { name: "Something else (not work)" }).fill("I want to kill myself");
await page.getByRole("button", { name: "I will do it now" }).click();
await page.getByText(/988/).first().waitFor();
check("crisis words show 988 care", true);
await page.goto(BASE + "/?fresh=2#lift");
await page.getByRole("heading", { name: "One small thing." }).waitFor();
posts.length = 0;
await page.getByRole("textbox", { name: "Something else (not work)" }).fill("Visit my sister");
await page.getByRole("button", { name: "I will do it now" }).click();
await page.getByRole("heading", { name: "Go. 10 minutes." }).waitFor();
await settle();
check("own action: only the key is sent", posts.length === 1 && JSON.parse(posts[0].body).key === "own" && !/sister/.test(posts[0].body), JSON.stringify(posts));
await page.getByRole("button", { name: "Not today" }).click();
await settle();
check("Not today goes back to Home", (await page.evaluate(() => location.hash)) === "");

await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log(`lift: all passed (${Math.round(seconds)} s)`);
