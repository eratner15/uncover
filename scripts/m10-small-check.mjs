import { auditedShot, auditBoth } from "./state-audit.mjs";
// M10 item 5: the Model cost card in Settings, and the Wins Wall offered on bad days (low-mood path and "Rough day, skip").
// Needs a finished First Uncover (run after scripts/screens.mjs, as in npm run gates). Changes no data: the evening
// state and the skip are mocked, so the real review for tonight stays as it is.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/m10-small-check.mjs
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
    await auditedShot(page, { path: `${OUT}/m10-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const tall = async (loc) => ((await loc.boundingBox())?.height ?? 0) >= 44;
const noDash = (t) => !/—/.test(t);

// ---- Settings: Model cost card, after App health ----
await page.goto(BASE + "/settings");
await page.locator("#mc-spent").waitFor();
const order = await page.evaluate(() => [...document.querySelectorAll("main > section h2")].map((x) => x.textContent));
check("Model cost card comes after App health", order.indexOf("Model cost") === order.indexOf("App health") + 1, JSON.stringify(order));
const mc = () => page.locator("#mc").innerText();
check("shows this month's spend in USD", /\$\d+\.\d\d spent in [A-Z][a-z]+/.test(await mc()), await mc());
check("shows the cap and what is left", /Cap: \$50\.00 a month\. Left: \$\d+\.\d\d\./.test(await mc()), await mc());
check("names the 80% stop", /stop at \$40\.00, which is 80% of the cap/.test(await mc()));
check("no 80% warning under the stop", !(await page.locator("#mc-warn").count()));
check("one meter, hidden from screen readers (the text says the value)", (await page.locator("#mc .mc-bar").count()) === 1 && (await page.locator("#mc .mc-bar").getAttribute("aria-hidden")) === "true");
check("no em dash in the card", noDash(await mc()));
check("no sideways scroll on Settings", !(await overflow()));
await page.locator("#mc").scrollIntoViewIfNeeded();
await shot("cost");

// Inspect the confirmation only. Never submit a delete request.
await page.locator("#yd-delete").click();
await page.locator("#yd-confirm").waitFor();
check("delete starts disabled", await page.locator("#yd-go").isDisabled());
await auditBoth(page, "settings-delete-confirm");
await page.locator("#yd-cancel").click();

// Over the stop (mocked): a one-line note shows.
await page.route("**/api/cost", (r) => r.fulfill({ json: { month_to_date_usd: 42.5, cap_usd: 50, stop_at_usd: 40, remaining_usd: 7.5, stopped: true, month: "2026-12" } }));
await page.goto(BASE + "/settings");
await page.locator("#mc-warn").waitFor();
check("note when spend passes 80% of the cap", /passed 80% of the cap/.test(await page.locator("#mc-warn").innerText()));
check("shows the right amount left", /Left: \$7\.50\./.test(await mc()));
check("meter is full width at most", (await page.locator("#mc .mc-bar > span").getAttribute("style")) === "width:85%");
await page.locator("#mc").scrollIntoViewIfNeeded();
await shot("cost-over");
await page.unroute("**/api/cost");

// ---- Low-mood path (#lift): one optional tap to the Wins Wall ----
await page.goto(BASE + "/#lift/home");
await page.getByRole("heading", { name: "One small thing." }).waitFor();
await page.waitForTimeout(300);
const liftWins = page.getByRole("link", { name: "See your wins" });
check("lift offers See your wins", await liftWins.isVisible());
check("lift says why", (await page.locator("body").innerText()).includes("Proof you get things done."));
check("lift wins link is at least 44px tall", await tall(liftWins));
check("no streak words on lift", !/streak/i.test(await page.locator("body").innerText()));
check("no sideways scroll on lift", !(await overflow()));
await liftWins.scrollIntoViewIfNeeded();
await shot("lift-wins");
await liftWins.click();
await page.getByRole("heading", { name: "Wins Wall" }).waitFor();
check("lift link opens the Wins Wall", new URL(page.url()).pathname === "/wins");

// ---- Evening "Rough day, skip": one optional tap to the Wins Wall ----
await page.route("**/api/evening", async (r) => {
  if (r.request().method() !== "GET") return r.fallback();
  const res = await r.fetch();
  const body = await res.json();
  await r.fulfill({ json: { ...body, review: null } });
});
await page.route("**/api/evening/skip", (r) => r.fulfill({ json: { ok: true, already: false } }));
await page.goto(BASE + "/evening");
await page.getByRole("textbox").waitFor();
await page.waitForTimeout(800); // the evening screen ignores taps for a short settle time after it changes (ghost-tap guard)
await page.getByRole("button", { name: "Rough day, skip" }).click();
await page.getByText("Rough day noted.").waitFor();
const evWins = page.getByRole("link", { name: "See your wins" });
check("skip offers See your wins", await evWins.isVisible());
check("skip says why", (await page.locator("body").innerText()).includes("Proof you get things done."));
check("skip wins link is at least 44px tall", await tall(evWins));
check("no streak words after skip", !/streak/i.test(await page.locator("body").innerText()));
check("no sideways scroll after skip", !(await overflow()));
await shot("skip-wins");
await evWins.click();
await page.getByRole("heading", { name: "Wins Wall" }).waitFor();
check("skip link opens the Wins Wall", new URL(page.url()).pathname === "/wins");

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `${failed} failed` : "all passed");
if (failed) process.exitCode = 1;
