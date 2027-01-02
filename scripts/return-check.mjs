// Restore the install, settings and breath states formerly captured only by hand.
// The map walkthrough leaves a local account with Home available.
import { createRequire } from "node:module";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { auditedShot, auditBoth } from "./state-audit.mjs";
const { chromium, devices } = createRequire(import.meta.url)("playwright");
const base = process.env.BASE ?? "http://localhost:8788";
const out = process.env.OUT ?? "/tmp/uncover-return";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const shot = (page, name) => auditedShot(page, { path: join(out, name + ".png") });
const phone = async (extra = {}) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, reducedMotion: "reduce",
    serviceWorkers: "block", ...extra,
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", e => errors.push(e));
  return page;
};

try {
  for (const theme of ["dark", "light"]) {
    const page = await phone({ colorScheme: theme, reducedMotion: "no-preference" });
    await page.addInitScript(t => localStorage.setItem("theme", t), theme);
    await page.goto(base + "/settings?theme=" + theme, { waitUntil: "networkidle" });
    await shot(page, "settings-" + theme);
    await page.goto(base + "/breathe?p=box&theme=" + theme, { waitUntil: "networkidle" });
    const button = name => page.getByRole("button", { name, exact: true });
    await button("Start").waitFor();
    if (await page.evaluate(() => document.documentElement.dataset.theme) !== theme) throw new Error("Wrong breathing theme");
    await shot(page, "calm-ready-" + theme);
    await button("Start").click();
    await button("Done").waitFor();
    await shot(page, "calm-running-" + theme);
    await button("Done").click();
    await page.getByText("Stopped.", { exact: true }).waitFor();
    await shot(page, "calm-after-" + theme);
    await page.close();
  }
  const reduced = await phone();
  await reduced.goto(base + "/breathe?p=box");
  await reduced.getByRole("button", { name: "Start", exact: true }).click();
  await reduced.getByRole("button", { name: "Done", exact: true }).waitFor();
  await shot(reduced, "calm-running-reduced-motion");
  await auditBoth(reduced, "running-reduced");
  if (await reduced.evaluate(() => document.getAnimations().some(a => a.playState === "running"))) {
    throw new Error("Unexpected animation during reduced motion");
  }
  await reduced.close();

  const ios = await phone({ ...devices["iPhone 13"], deviceScaleFactor: 1 });
  for (const [path, name] of [["/", "home"], ["/settings", "settings"]]) {
    await ios.goto(base + path, { waitUntil: "networkidle" });
    await ios.locator(".uc-install-hint").waitFor();
    if (path === "/") await ios.locator(".uc-home").waitFor();
    await shot(ios, name + "-ios-install-hint");
    await auditBoth(ios, name + "-install");
  }
  if (errors.length) throw errors[0];
} finally {
  await browser.close();
}
