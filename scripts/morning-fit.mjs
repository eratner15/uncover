// Morning launch field fit at 390 x 844 (docs/experiments.md E6). Counts top-three fields that hide part of their text.
// Run on a local DB where First Uncover is done (for example after scripts/map-screens.mjs).
//   BASE=http://localhost:8788 node scripts/morning-fit.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const LONG = ["Family TV block: write the one-page concept for the pilot", "LCS research outputs: pick the next note to publish this week", "Zenith: check if the proposal got a reply from Jaime"];
const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(BASE + "/#morning");
await page.getByRole("heading", { name: /Evan\./ }).waitFor();
await page.waitForTimeout(800);
const clipped = () => page.evaluate(() => [1, 2, 3].map((i) => {
  const el = document.querySelector(`[aria-label="Task ${i}"]`);
  return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
}).filter(Boolean).length);
const suggested = await clipped();
for (let i = 0; i < 3; i++) await page.getByRole("textbox", { name: `Task ${i + 1}` }).fill(LONG[i]);
const long = await clipped();
await page.getByRole("textbox", { name: "Task 1" }).press("Enter");
const oneLine = await page.getByRole("textbox", { name: "Task 1" }).inputValue();
const height = await page.evaluate(() => document.documentElement.scrollHeight);
console.log(JSON.stringify({ clippedSuggested: suggested, clippedLong: long, enterKeepsOneLine: !oneLine.includes("\n"), pageHeight: height, errors: errors.length }));
await b.close();
