import { auditedShot } from "./state-audit.mjs";
// Transition coach walk-through (M2 item 2). Run on a local DB after First Uncover (the gates do).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/transition-check.mjs
// Local dev has no calendar feeds, so it adds a switch by hand 90 minutes from now.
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
    await auditedShot(page, { path: `${OUT}/transition-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(350);
await page.goto(BASE + "/");
await page.getByText("Today's one thing").waitFor();
await page.getByRole("button", { name: "Plan my next switch" }).click();
await page.getByRole("heading", { name: /Your next/ }).waitFor();
check("empty list says to add by hand", await page.getByText("Your calendars are not connected yet. Add a switch by hand.").isVisible());
await page.getByRole("button", { name: "Add a switch by hand" }).click();
const at = await page.evaluate(() => new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(Date.now() + 90 * 60000)));
await page.getByRole("textbox", { name: "What is next" }).fill("School pickup");
await page.getByLabel("Start time").fill(at);
await shot("add");
await page.getByRole("button", { name: "Add", exact: true }).click();
await page.getByText("Wrap up", { exact: true }).waitFor();
await settle();
check("wrap shows leave-by", /^Leave by /.test(await page.locator("p.serif").first().innerText()));
// Home card (E12): clock times, not a countdown that goes stale while Home stays open.
await page.goto(BASE + "/");
await page.locator(".switch-btn").waitFor();
const card = (await page.locator(".switch-btn").innerText()).replace(/\s+/g, " ");
check("Home switch card says leave-by clock time", /Leave by \d{1,2}:\d\d [AP]M for the \d{1,2}:\d\d/.test(card), card);
check("Home switch card says the wrap-up alarm time", /Wrap-up alarm at \d{1,2}:\d\d [AP]M\./.test(card), card);
check("Home switch card has no countdown", !/ in \d+ min/.test(card), card);
// E15: Home cards keep the text off the border, and the coach mic sits beside its text, not above it.
const geo = (sels) => page.evaluate((sels) => sels.map((sel) => {
  const b = document.querySelector(sel);
  if (!b || b.hidden) return { sel, skip: true };
  const r = b.getBoundingClientRect();
  const kids = [...b.querySelectorAll("*")].map((e) => e.getBoundingClientRect()).filter((k) => k.height > 0);
  const top = Math.min(...kids.map((k) => k.top)) - r.top;
  const bottom = r.bottom - Math.max(...kids.map((k) => k.bottom));
  const svg = b.querySelector("svg")?.getBoundingClientRect();
  const text = b.querySelector(":scope > span")?.getBoundingClientRect();
  const beside = !svg || !text || (svg.right <= text.left && svg.top + svg.height / 2 > text.top && svg.top + svg.height / 2 < text.bottom);
  const aside = b.querySelector(":scope > span:last-child")?.getBoundingClientRect();
  const sideBySide = !aside || !text || aside === text || aside.left >= text.right || aside.top < text.bottom;
  return { sel, top: Math.round(top), bottom: Math.round(bottom), beside: beside && sideBySide };
}), sels);
const geoChecks = (where, list) => { for (const g of list) {
  if (g.skip) continue;
  check(`${where} ${g.sel} text at least 12 px from the border`, g.top >= 12 && g.bottom >= 12, JSON.stringify(g));
  check(`${where} ${g.sel} icon or time beside the text`, g.beside, JSON.stringify(g));
} };
geoChecks("Home", await geo([".switch-btn", ".coach-btn", ".review-btn"]));
await page.goto(BASE + "/#transition");
await page.locator(".switch-row").first().waitFor();
geoChecks("Switch list", await geo([".switch-row"]));
await page.goto(BASE + "/");
await page.locator(".switch-btn").waitFor();
await page.locator(".switch-btn").click();
await page.getByText("Wrap up", { exact: true }).waitFor();
await settle();
await page.getByRole("radio", { name: "30 min" }).click();
await page.waitForTimeout(600);
const t = await page.evaluate(() => fetch("/api/transitions").then((r) => r.json()));
const item = t.items.find((i) => i.title === "School pickup");
check("travel change moves leave-by (start - 30 x 1.5 - 15)", item && Date.parse(item.start) - Date.parse(item.leave_by) === 60 * 60000, JSON.stringify(item));
await page.getByRole("textbox", { name: "Next step is..." }).fill("Send the deck to Jaime");
await shot("wrap");
await page.getByRole("button", { name: "Save and wrap up" }).click();
await page.getByRole("button", { name: "I'm leaving now" }).waitFor();
await settle();
check("walk out shows the one-pocket line", await page.getByText("Keys, phone, wallet. One pocket.").isVisible());
await shot("walk");
await page.getByRole("button", { name: "I'm leaving now" }).click();
await page.getByRole("heading", { name: "Go." }).waitFor();
check("delta line shows", /You left \d+ minutes early\.|You left on time\./.test(await page.locator("p.muted").first().innerText()));
await page.getByRole("button", { name: "Done" }).click();
await page.getByText("Today's one thing").waitFor();
await page.waitForTimeout(600);
check("Home offers the question about the last switch", await page.getByRole("button", { name: "One question about your last switch" }).isVisible());
await page.goto(BASE + "/#transition");
await page.getByText("What slowed you? Tap any that fit.").waitFor();
await page.getByRole("button", { name: "One more thing" }).click();
await shot("after");
await page.getByRole("button", { name: "Save" }).click();
await page.getByText(/Saved\./).waitFor();
const log = await page.evaluate(() => fetch("/api/transitions").then((r) => r.json()));
check("answer saved, question closed", log.open === null);
check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `${failed} failed` : "all passed");
if (failed) process.exitCode = 1;
