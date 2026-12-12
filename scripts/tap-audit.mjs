// Tap target audit at 390 x 844 (docs/experiments.md E16). Local dev server only, run after the gates walk-throughs
// (it needs a finished First Uncover). Counts visible buttons, links and inputs smaller than 44 x 44 CSS px
// (Apple HIG minimum). Text-link buttons count by their tappable box, not their text.
// Usage: BASE=http://localhost:8788 node scripts/tap-audit.mjs   (exit 1 if any target is too small)
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE ?? "http://localhost:8788";
const MIN = 44;
const routes = ["/", "/#morning", "/#coach", "/#transition", "/#focus", "/#reset", "/#review", "/#restart", "/#uncover", "/#merge", "/#paths", "/#stalls", "/#playbook", "/#snap", "/#chain", "/#repair", "/#facts", "/#thought", "/#rsd", "/#lift", "/#travel", "/#northstar", "/#brain", "/#ideas", "/#summary", "/#curve", "/#serving", "/#retro", "/#asrs", "/#map", "/evening", "/wins", "/breathe", "/breathe?p=ground", "/breathe?p=settle", "/breathe?p=cards", "/breathe?p=whys", "/settings"];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let small = 0;
for (const r of routes) {
  await page.goto(BASE + r, { waitUntil: "networkidle" }).catch(() => {});
  await page.waitForTimeout(700);
  const found = await page.evaluate((MIN) => {
    const out = [];
    for (const el of document.querySelectorAll("button, a[href], input, select, textarea, [role=button], [role=radio], [role=checkbox]")) {
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || el.closest("[hidden]")) continue;
      if (b.width < MIN || b.height < MIN) out.push(`${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 30)}" ${Math.round(b.width)}x${Math.round(b.height)}`);
    }
    return out;
  }, MIN);
  small += found.length;
  console.log(`${found.length ? "SMALL" : "ok   "} ${r}${found.length ? "\n  " + found.join("\n  ") : ""}`);
}
await browser.close();
console.log(`small targets: ${small}; page errors: ${errors.length}`);
process.exit(small ? 1 : 0);
