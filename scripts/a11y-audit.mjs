// Accessibility audit at 390 x 844, dark theme (docs/experiments.md E18). Local dev server only, run after the gates
// walk-throughs (it needs a finished First Uncover). Runs every axe-core WCAG 2.0/2.1 A and AA rule except
// color-contrast (scripts/contrast-audit.mjs covers that in both themes): names on buttons, links and fields, labels,
// roles, ARIA, landmarks, page language and title. Also opens each screen's first step only; deeper steps are
// covered by the walk-through screenshots.
// Usage: BASE=http://localhost:8788 node scripts/a11y-audit.mjs   (exit 1 on any violation)
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const axeSource = require("node:fs").readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const BASE = process.env.BASE ?? "http://localhost:8788";
const routes = ["/", "/#morning", "/#coach", "/#transition", "/#focus", "/#reset", "/#review", "/#restart", "/#uncover", "/#merge", "/#paths", "/#stalls", "/#playbook", "/#snap", "/#chain", "/#repair", "/#facts", "/#thought", "/#rsd", "/#lift", "/#travel", "/#northstar", "/#brain", "/#ideas", "/#summary", "/#curve", "/#serving", "/#retro", "/#asrs", "/#map", "/evening", "/wins", "/breathe", "/breathe?p=ground", "/breathe?p=settle", "/breathe?p=cards", "/breathe?p=whys", "/settings"];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", colorScheme: "dark" });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let fails = 0;
const byRule = {};
for (const r of routes) {
  await page.goto(BASE + r, { waitUntil: "networkidle" }).catch(() => {});
  await page.waitForTimeout(700);
  await page.addScriptTag({ content: axeSource });
  const res = await page.evaluate(async () => {
    // @ts-ignore axe is injected above
    const out = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      rules: { "color-contrast": { enabled: false } },
    });
    return out.violations.flatMap((v) => v.nodes.map((n) => ({ rule: v.id, line: `${v.id}: ${n.target.join(" ")} ${n.html.slice(0, 90)}` })));
  });
  fails += res.length;
  for (const x of res) byRule[x.rule] = (byRule[x.rule] ?? 0) + 1;
  console.log(`${res.length ? "FAIL " : "ok   "} ${r}${res.length ? "\n  " + res.map((x) => x.line).join("\n  ") : ""}`);
}
await browser.close();
console.log(`by rule: ${JSON.stringify(byRule)}`);
console.log(`a11y violations: ${fails}; page errors: ${errors.length}`);
process.exit(fails ? 1 : 0);
