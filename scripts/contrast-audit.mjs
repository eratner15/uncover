// Color contrast audit at 390 x 844, dark and light (docs/experiments.md E17). Local dev server only, run after the
// gates walk-throughs (it needs a finished First Uncover). Runs the axe-core "color-contrast" rule (WCAG 2.1 AA:
// 4.5:1 for body text, 3:1 for large text) on every route in both color schemes.
// Usage: BASE=http://localhost:8788 node scripts/contrast-audit.mjs   (exit 1 if any text fails)
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const axeSource = require("node:fs").readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const BASE = process.env.BASE ?? "http://localhost:8788";
const routes = ["/", "/#morning", "/#coach", "/#transition", "/#focus", "/#reset", "/#review", "/#restart", "/#uncover", "/#merge", "/#paths", "/#stalls", "/#playbook", "/#snap", "/#chain", "/#repair", "/#facts", "/#thought", "/#rsd", "/#lift", "/#travel", "/#northstar", "/#brain", "/#ideas", "/#summary", "/#curve", "/#serving", "/#retro", "/#asrs", "/#map", "/evening", "/wins", "/breathe", "/breathe?p=ground", "/breathe?p=settle", "/breathe?p=cards", "/breathe?p=whys", "/settings"];

const browser = await chromium.launch();
let fails = 0;
const errors = [];
for (const scheme of ["dark", "light"]) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", colorScheme: scheme });
  page.on("pageerror", (e) => errors.push(String(e)));
  // The app keeps its theme in localStorage ("?theme=light" sets it); settings also follows the system scheme.
  await page.addInitScript((t) => { try { localStorage.setItem("theme", t); } catch {} }, scheme);
  for (const r of routes) {
    await page.goto(BASE + r, { waitUntil: "networkidle" }).catch(() => {});
    await page.waitForTimeout(700);
    await page.addScriptTag({ content: axeSource });
    const res = await page.evaluate(async () => {
      // @ts-ignore axe is injected above
      const out = await window.axe.run(document, { runOnly: { type: "rule", values: ["color-contrast"] } });
      // axe leaves text over gradients, grain or translucent layers "incomplete". Check those here: blend the solid
      // background colors of the ancestors (gradients and images ignored, page ground under all) and the text color.
      const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
      const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
      const ground = parse(getComputedStyle(document.body).backgroundColor) ?? [0, 0, 0, 1];
      const own = [];
      let checked = 0;
      for (const v of out.incomplete) for (const n of v.nodes) {
        const el = document.querySelector(n.target[0]);
        if (!el) continue;
        const layers = [];
        let op = 1;
        for (let a = el; a && a.nodeType === 1; a = a.parentElement) {
          const cs = getComputedStyle(a);
          op *= Number(cs.opacity);
          const bg = parse(cs.backgroundColor);
          if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break; }
        }
        let bg = ground[3] >= 1 ? ground : [0, 0, 0, 1];
        for (const l of layers.reverse()) bg = over(l, bg);
        // A gradient fill on the element itself or a near ancestor (gold buttons): check against every color stop.
        let stops = [bg];
        for (let a = el, d = 0; a && a.nodeType === 1 && d < 3; a = a.parentElement, d++) {
          const img = getComputedStyle(a).backgroundImage;
          if (img.startsWith("linear-gradient")) { stops = (img.match(/rgba?\([^)]+\)/g) ?? []).map(parse).map((c) => over(c, bg)); break; }
        }
        const cs = getComputedStyle(el);
        const fgc = parse(cs.color); if (!fgc) continue;
        let ratio = Infinity;
        for (const st of stops) {
          const fg = over([fgc[0], fgc[1], fgc[2], fgc[3] * op], st);
          const L1 = lum(fg), L2 = lum(st);
          ratio = Math.min(ratio, (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05));
        }
        const px = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
        const need = px >= 24 || (bold && px >= 18.66) ? 3 : 4.5;
        checked++;
        if (ratio < need) own.push(`${n.target.join(" ")} "${(el.textContent || "").trim().slice(0, 30)}" ${ratio.toFixed(2)}:1 (need ${need}) [own check]`);
      }
      return [`theme=${document.documentElement.dataset.theme ?? "system"} axe-unsure=${checked}`, ...own, ...out.violations.flatMap((v) => v.nodes.map((n) => {
        const d = n.any[0]?.data ?? {};
        return `${n.target.join(" ")} "${(n.html.replace(/<[^>]+>/g, "").trim()).slice(0, 30)}" ${d.contrastRatio}:1 (need ${d.expectedContrastRatio}) fg ${d.fgColor} bg ${d.bgColor}`;
      }))];
    });
    const info = res.shift();
    fails += res.length;
    console.log(`${res.length ? "LOW  " : "ok   "} ${scheme} ${r} (${info})${res.length ? "\n  " + res.join("\n  ") : ""}`);
  }
  await page.close();
}
await browser.close();
console.log(`low contrast: ${fails}; page errors: ${errors.length}`);
process.exit(fails ? 1 : 0);
