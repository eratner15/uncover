import { auditedShot } from "./state-audit.mjs";
// Snap kit walk-through (M4 item 1). Timed: the whole STOP flow must finish in 60 s or less.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/snap-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York" });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/snap-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(400);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const body = () => page.locator("body").innerText();

await page.goto(BASE + "/");
await page.getByText("Today's one thing").waitFor();
await settle();
const before = await page.evaluate(() => fetch("/api/snap").then((r) => r.json()));
const t0 = Date.now();
await page.getByRole("button", { name: /About to snap\?/ }).click();
await page.getByText("Stop.", { exact: true }).waitFor();
await settle();
check("stock line on screen", await page.getByText("Give me a second.", { exact: true }).isVisible());
await shot("stop");
await page.getByRole("button", { name: "I'm about to snap" }).click();
// Two physiological sighs run in the calm layer (about 18 s), then it closes on its own.
await page.getByText("Observe.", { exact: true }).waitFor({ timeout: 40000 });
await settle();
await page.locator('[data-signal="hot_face"]').click();
await page.locator('[data-signal="tight_jaw"]').click();
check("signals toggle", (await page.locator('[data-signal="hot_face"]').getAttribute("aria-checked")) === "true");
check("no sideways scroll on Observe", !(await overflow()));
await shot("observe");
await page.getByRole("button", { name: "Next", exact: true }).click();
await page.getByText("Proceed. One choice.").waitFor();
await settle();
await page.locator('[data-choice="say_second"]').click();
check("choice shows the line to say", /Say: "Give me a second\."/.test(await body()));
await page.locator('[data-tipp="cold_water"]').click();
await page.waitForTimeout(1200);
check("TIPP timer runs", /Cold water on your face: \d+ s/.test(await body()));
await shot("proceed");
await page.getByRole("button", { name: "Done", exact: true }).click();
await page.getByText("You caught it.").waitFor();
const secs = (Date.now() - t0) / 1000;
check("STOP flow in 60 s or less", secs <= 60, `${secs.toFixed(1)} s`);
const after = await page.evaluate(() => fetch("/api/snap").then((r) => r.json()));
check("one more catch counted", after.caught === before.caught + 1, `${before.caught} -> ${after.caught}`);
check("catch count shown in plain words", /catch(es)? this week\./i.test(await body()));
check("no streak words", !/streak|in a row|badge|points/i.test(await body()));
check("no em dashes", !(await body()).includes("—"));
await shot("done");

// After a snap: logged, never counted as a catch.
await page.goto(BASE + "/#snap/after");
await page.getByText("Stop.", { exact: true }).waitFor();
await settle();
await page.getByRole("button", { name: "I already snapped" }).click();
await page.getByText("Observe.", { exact: true }).waitFor({ timeout: 40000 });
await settle();
await page.getByRole("button", { name: "Next", exact: true }).click();
await page.getByText("Proceed. One choice.").waitFor();
await settle();
await page.locator('[data-choice="pause_10"]').click();
await page.getByRole("button", { name: "Done", exact: true }).click();
await page.getByText("You stopped it from growing.").waitFor();
const after2 = await page.evaluate(() => fetch("/api/snap").then((r) => r.json()));
check("after-snap use is not a catch", after2.caught === after.caught && after2.after === after.after + 1);

// Entry point: the coach quick start.
await page.goto(BASE + "/#coach");
await page.getByRole("button", { name: "I'm about to snap" }).waitFor();
await settle();
await page.getByRole("button", { name: "I'm about to snap" }).click();
await page.waitForFunction(() => location.hash === "#snap/coach");
check("coach quick start opens the Snap kit", true);

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `snap-check: ${failed} failed` : "snap-check: all passed");
if (failed) process.exitCode = 1;
