// Use the same checks on real, populated UI states and on direct links.
// auditBoth(page, name) registers a transient screen that needs no screenshot.
import { createRequire } from "node:module";
import { basename } from "node:path";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

function checkTargets() {
  const out = [];
  for (const el of document.querySelectorAll("button, a[href], summary, input, select, textarea, [role=button], [role=radio], [role=checkbox]")) {
    // A checkbox inside a label activates across the whole label, including its text.
    const label = el.matches('input[type="checkbox"], input[type="radio"]') ? el.closest("label") : null;
    const target = label?.control === el && getComputedStyle(label).pointerEvents !== "none" ? label : el;
    const b = target.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || el.closest("[hidden]")) continue;
    // Chromium can report 43.99994 px at a fractional transform offset. Round below
    // its 1/64 CSS px layout precision without accepting a genuinely smaller control.
    if (+b.width.toFixed(3) < 44 || +b.height.toFixed(3) < 44) out.push(`${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 30)}" ${b.width.toFixed(3)}x${b.height.toFixed(3)}`);
  }
  if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push("Horizontal overflow");
  return out;
}

async function checkAxe(mode) {
  const out = await window.axe.run(document, {
    runOnly: mode === "contrast"
      ? { type: "rule", values: ["color-contrast"] }
      : { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    rules: { "color-contrast": { enabled: mode !== "a11y" } },
  });
  // For axe's incomplete text checks, blend ancestor backgrounds in painting order.
  // Convert CSS color-mix() results and other computed colors into sRGB.
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const colors = new Map();
  function parse(value) {
    if (!colors.has(value)) {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = value;
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
      colors.set(value, [r, g, b, a / 255]);
    }
    return colors.get(value);
  }
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ground = parse(getComputedStyle(document.body).backgroundColor) ?? [0, 0, 0, 1];
  const own = [];
  for (const v of out.incomplete.filter((rule) => rule.id === "color-contrast")) for (const n of v.nodes) {
    const el = document.querySelector(n.target[0]);
    if (!el) continue;
    const layers = [];
    let op = 1;
    for (let a = el; a && a.nodeType === 1; a = a.parentElement) {
      const cs = getComputedStyle(a);
      op *= Number(cs.opacity);
      // A sheet can be several ancestors above its text. Stop at its opaque gradient,
      // so a picker is measured against the sheet, not the shadow behind it.
      if (cs.backgroundImage.startsWith("linear-gradient")) {
        const stops = (cs.backgroundImage.match(/(?:rgba?|oklab|oklch|color)\([^)]+\)/g) ?? []).map(parse);
        if (stops.length) layers.push(stops);
        if (stops.length && stops.every((color) => color[3] === 1)) break;
      }
      const bg = parse(cs.backgroundColor);
      if (bg[3]) layers.push([bg]);
      if (bg[3] === 1) break;
    }
    let stops = [ground[3] === 1 ? ground : [0, 0, 0, 1]];
    for (const layer of layers.reverse()) {
      stops = stops.flatMap((under) => layer.map((top) => over(top, under)));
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
    if (ratio < need) own.push(`${n.target.join(" ")} "${(el.textContent || "").trim().slice(0, 30)}" ${ratio.toFixed(2)}:1 (need ${need}) [own check]`);
  }
  return [...own, ...out.violations.flatMap((v) => v.nodes.map((n) => {
    if (v.id !== "color-contrast") return `${v.id}: ${n.target.join(" ")}`;
    const d = n.any[0]?.data ?? {};
    return `${n.target.join(" ")} "${(n.html.replace(/<[^>]+>/g, "").trim()).slice(0, 30)}" ${d.contrastRatio}:1 (need ${d.expectedContrastRatio}) fg ${d.fgColor} bg ${d.bgColor}`;
  }))];
}

// Wait for entrance fades, color transitions and fonts. A breathing loop never ends.
async function settleScreen(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.allSettled(document.getAnimations()
      .filter((a) => a.playState === "running" && a.effect?.getComputedTiming().endTime <= 1000)
      .map((a) => a.finished));
  });
}

export async function auditState(page, name, mode = "all") {
  await settleScreen(page);
  return checkScreen(page, name, mode);
}

async function checkScreen(page, name, mode) {
  const errors = [];
  if (mode === "all" || mode === "taps") errors.push(...await page.evaluate(checkTargets));
  if (mode !== "taps") {
    // Evaluate in the page's test context. Inserting a script tag fails on the strict-CSP report.
    if (!await page.evaluate(() => !!window.axe)) await page.evaluate(axeSource);
    errors.push(...await page.evaluate(checkAxe, mode));
  }
  console.log(`${errors.length ? "FAIL" : "ok"} ${mode} ${name}${errors.length ? "\n  " + errors.join("\n  ") : ""}`);
  if (errors.length) process.exitCode = 1;
  return errors.length;
}

export async function auditedShot(page, options) {
  await settleScreen(page);
  await page.screenshot(options);
  await checkScreen(page, basename(options.path), "all");
}

export async function auditBoth(page, name) {
  const saved = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  try {
    for (const theme of ["dark", "light"]) {
      await page.evaluate((t) => document.documentElement.dataset.theme = t, theme);
      await auditState(page, `${name}-${theme}`);
    }
  } finally {
    await page.evaluate((t) => {
      if (t === null) document.documentElement.removeAttribute("data-theme");
      else document.documentElement.dataset.theme = t;
    }, saved);
  }
}

const routes = ["/", "/#morning", "/#coach", "/#transition", "/#focus", "/#reset", "/#review", "/#review/decisions", "/#restart", "/#uncover", "/#merge", "/#paths", "/#stalls", "/#playbook", "/#snap", "/#chain", "/#repair", "/#facts", "/#thought", "/#rsd", "/#lift", "/#travel", "/#northstar", "/#brain", "/#ideas", "/#summary", "/#curve", "/#serving", "/#retro", "/#asrs", "/#map", "/evening", "/wins", "/breathe", "/breathe?p=ground", "/breathe?p=settle", "/breathe?p=cards", "/breathe?p=whys", "/settings"];

export async function auditRoutes(mode) {
  const { chromium } = require("playwright");
  const base = process.env.BASE ?? "http://localhost:8788";
  const browser = await chromium.launch();
  const failures = [];
  try {
    for (const scheme of ["dark", "light"]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", colorScheme: scheme });
      page.on("pageerror", (e) => failures.push(String(e)));
      await page.addInitScript((t) => localStorage.setItem("theme", t), scheme);
      for (const route of routes) {
        try {
          const response = await page.goto(base + route, { waitUntil: "networkidle" });
          if (response && !response.ok()) throw new Error(`HTTP ${response.status()}`);
          await page.waitForTimeout(700);
          if (route === "/#map") await page.locator(".uc-map .sky").waitFor({ timeout: 3000 });
          if (route === "/#focus") await page.getByRole("heading", { name: "Pick your 3" }).waitFor({ timeout: 3000 });
          if (route === "/#review/decisions") await page.getByRole("heading", { name: "Decision log" }).waitFor({ timeout: 3000 });
          if (route.startsWith("/#") && await page.locator(".uc-home").isVisible()) throw new Error("Home rendered for a deep link");
          const count = await auditState(page, `${scheme} ${route}`, mode);
          if (count) failures.push(`${scheme} ${route}: ${count} failures`);
        } catch (e) {
          failures.push(`${scheme} ${route}: ${e.message}`);
        }
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
  if (failures.length) throw new Error(failures.join("\n"));
}
