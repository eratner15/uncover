import { auditedShot } from "./state-audit.mjs";
// Stall Heatmap walk-through (M3 item 1). Run after First Uncover (scripts/screens.mjs), so some threads are stalled.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/stalls-check.mjs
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
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/stalls-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const body = () => page.locator("body").innerText();

await page.goto(BASE + "/#uncover");
await page.getByRole("heading", { name: "Build path" }).waitFor();
const door = page.getByRole("button", { name: /Where things stall/ });
await page.waitForFunction(() => /stalled|Nothing is stalled/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => undefined);
check("Uncover has the stalls door with a count", /\d+ stalled|Nothing is stalled/.test(await door.innerText()), await door.innerText());
await door.click();
await page.getByRole("heading", { name: "Where things stall" }).waitFor();
await page.waitForTimeout(300);
const api = await page.evaluate(() => fetch("/api/stalls").then((r) => r.json()));
check("api returns 5 stages and 4 domains", api.stages.length === 5 && api.domains.length === 4, JSON.stringify(api.stages));
if (api.total) {
  check("grid shows one button per stalled cell", (await page.getByRole("button", { name: /stalled$/ }).count()) === api.cells.filter((c) => c.threads.length).length);
  check("the biggest cell opens on load", /I think (it stalls|they stall)/.test(await body()));
  const first = api.cells.find((c) => c.threads.length);
  await page.getByRole("button", { name: `${first.domain}, ${first.stage[0].toUpperCase()}${first.stage.slice(1)}: ${first.threads.length} stalled` }).click();
  check("tapping a cell lists its threads", await page.getByRole("button", { name: new RegExp(first.threads[0].name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().isVisible());
} else {
  check("empty state says nothing is stalled", /Nothing is stalled right now/.test(await body()));
}
check("no sideways scroll", !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
check("no em dashes", !(await body()).includes("—"));
await shot("map");
if (api.total) {
  const t = api.cells.find((c) => c.threads.length).threads[0];
  await page.getByRole("button", { name: new RegExp(t.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
  await page.waitForFunction((id) => location.hash === `#restart/${id}`, t.id, { timeout: 3000 }).then(() => check("a thread opens its restart kit", true)).catch(() => check("a thread opens its restart kit", false, page.url()));
}
check("no console errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `FAILED ${failed}` : "all passed");
if (failed) process.exitCode = 1;
