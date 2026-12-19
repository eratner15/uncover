import { auditedShot, auditBoth } from "./state-audit.mjs";
// "Your days and your brain" walk-through (M9 items 2 and 3). 390 x 844, dark and light.
// Local dev has no ENCRYPTION_KEY, so parts show "Not saved" (the encrypted save is covered in test/brain.test.ts).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/brain-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "/tmp/brain-check";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", serviceWorkers: "block", hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const sent = [];
page.on("request", (r) => { if (r.method() !== "GET") sent.push({ url: r.url(), method: r.method(), body: r.postData() ?? "" }); });
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  (${detail})`}`); if (!ok) failed++; };
const shot = async (name) => {
  await page.waitForTimeout(300);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(page, { path: `${OUT}/brain-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const heading = (name) => page.getByRole("heading", { name, exact: true });
const hub = async () => { await btn("Back").click(); await heading("Your days and your brain").waitFor(); };

// Hub from the Uncover home.
await page.goto(BASE + "/#uncover");
const door = page.getByRole("button", { name: /^Your days and your brain/ });
await door.waitFor();
check("Uncover home has the door", true);
await door.click();
await heading("Your days and your brain").waitFor();
check("hub says nothing saves without a key", await page.getByText("The app has no encryption key yet, so nothing saves.").isVisible());
for (const d of [/^Your typical weekday/, /^A travel day/, /^Your energy across the day/, /^Transitions that hurt/, /^Your ADHD patterns/, /^Tools you started/, /^ADHD screener \(optional\)/]) {
  check(`hub door ${d.source}`, await page.getByRole("button", { name: d }).isVisible());
}
check("hub: no sideways scroll", !(await overflow()));
await shot("hub");

// M11 item 2: today against the plan. No plan and no focus today: no card. With a plan (mocked: local dev has no key): two rings and a line.
await page.waitForTimeout(400);
check("today card hidden with no plan and no focus", !(await page.locator("[data-brain-today]").isVisible()));
{
  const planned = Array.from({ length: 48 }, (_, i) => (i >= 46 || i < 14 ? "sleep" : i >= 18 && i < 24 ? "deep" : null));
  const actual = Array.from({ length: 48 }, (_, i) => (i === 18 || i === 19 ? "deep" : null));
  await page.route("**/api/brain/today", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({
    date: "2026-12-11", now_min: 600, travel: false, weekend: false, planned, actual, planned_min: 60, planned_total_min: 180, actual_min: 60, in_window_min: 60,
    line: "Deep work so far: 1 h of 1 h planned by now. 1 h of it in your planned window." }) }));
  await page.goto(BASE + "/#brain");
  await heading("Your days and your brain").waitFor();
  const card = page.locator("[data-brain-today]");
  await card.waitFor();
  check("today card shows the plan and the actual ring", await page.getByRole("img", { name: /outer ring is your plan/ }).isVisible());
  check("today card says the line", /Deep work so far: 1 h of 1 h planned by now/.test(await card.innerText()));
  check("today card: no streak words", !/streak|in a row|points|badge/i.test(await card.innerText()));
  check("hub with today card: no sideways scroll", !(await overflow()));
  await shot("today");
  await page.unroute("**/api/brain/today");
}

// Day Ring: drag with the Sleep brush from about 11 PM over midnight to about 7 AM.
await page.getByRole("button", { name: /^Your typical weekday/ }).click();
await heading("Your typical weekday").waitFor();
const ring = page.getByRole("img", { name: /24-hour ring/ });
const box = await ring.boundingBox();
const cx = box.x + box.width / 2, cy = box.y + box.height / 2, rad = box.width * (116 / 320);
const at = (slot) => { const a = (slot + 0.5) / 48 * 2 * Math.PI; return [cx + rad * Math.sin(a), cy - rad * Math.cos(a)]; };
await page.mouse.move(...at(46));
await page.mouse.down();
for (let s = 46; s <= 48 + 13; s++) await page.mouse.move(...at(s % 48), { steps: 2 });
await page.mouse.up();
const list = async () => (await page.locator("ul li").allInnerTexts()).join(" | ");
check("drag paints sleep across midnight", /Sleep: 11 PM to 7 AM \(8 h\)/.test(await list()), await list());
// The no-drag way: Deep work 9 AM to noon.
await page.getByText("Set times instead of dragging").click();
await page.getByLabel("Part of the day", { exact: true }).selectOption({ label: "Deep work" });
await page.getByLabel("From", { exact: true }).selectOption({ label: "9 AM" });
await page.getByLabel("To", { exact: true }).selectOption({ label: "noon" });
await btn("Add to the ring").click();
check("time form paints deep work", /Deep work: 9 AM to noon \(3 h\)/.test(await list()), await list());
check("brush is a radio group", (await page.getByRole("radio", { name: "Erase" }).count()) === 1);
check("ring: no sideways scroll", !(await overflow()));
await shot("ring");
await btn("Save").click();
await page.getByText("Not saved: the app has no encryption key yet.").waitFor();
check("save without a key says not saved", true);
check("ring save sent 48 slots", sent.some((s) => s.method === "PUT" && s.url.endsWith("/api/brain/weekday_ring") && JSON.parse(s.body).data.length === 48));
await hub();

// Energy curve: one finger stroke, high in the morning, low after lunch.
await page.getByRole("button", { name: /^Your energy across the day/ }).click();
await heading("Your energy across the day").waitFor();
const chart = page.getByRole("img", { name: /^Energy across the day/ });
const cb = await chart.boundingBox();
const px = (hour, level) => [cb.x + ((40 + ((hour - 6) / 18) * 268) / 320) * cb.width, cb.y + ((12 + (1 - level / 100) * 160) / 200) * cb.height];
await page.mouse.move(...px(7, 40));
await page.mouse.down();
for (const [hr, lv] of [[9, 85], [10, 90], [12, 60], [14, 20], [15, 25], [18, 55], [21, 50], [23, 30]]) await page.mouse.move(...px(hr, lv), { steps: 4 });
await page.mouse.up();
const said = await page.locator("p[aria-live]").first().innerText();
check("drawing gives a peak and a low", /^Highest around (8|9|10) AM to (10|11) AM|noon\. Lowest around (1|2|3) PM to (3|4|5) PM\.$/.test(said) && /Lowest around (1|2|3) PM/.test(said), said);
await shot("energy");
await page.getByText("Pick by time blocks instead").click();
await page.getByLabel("6 AM to 9 AM", { exact: true }).selectOption({ label: "High" });
await btn("Use these").click();
check("blocks redraw the curve", (await page.locator("p[aria-live]").first().innerText()).length > 0);
await hub();

// Transition cards: multi-select.
await page.getByRole("button", { name: /^Transitions that hurt/ }).click();
await heading("Which transitions hurt?").waitFor();
await btn("Leaving the house").click();
await btn("Bedtime").click();
await btn("Bedtime").click();
await btn("Switching from LCS to Cafecito").click();
check("cards toggle", (await page.locator('[aria-pressed="true"]').count()) === 2);
await shot("transitions");
await btn("Save").click();
await page.getByText("Not saved: the app has no encryption key yet.").waitFor();
check("transitions save sends the picked keys", sent.some((s) => s.url.endsWith("/api/brain/transitions") && JSON.parse(s.body).data.join() === "leave_house,lcs_to_cafecito"));
await hub();

// Behavior cards: 1 to 5.
await page.getByRole("button", { name: /^Your ADHD patterns/ }).click();
await heading("Your ADHD patterns").waitFor();
check("seven behavior cards", (await page.getByRole("radiogroup").count()) === 7);
await page.getByRole("radiogroup", { name: "Time blindness" }).getByRole("radio", { name: "5, All the time" }).click();
await page.getByRole("radiogroup", { name: "Task paralysis" }).getByRole("radio", { name: "4, Very often" }).click();
check("one rating per card", (await page.getByRole("radiogroup", { name: "Time blindness" }).locator('[aria-checked="true"]').count()) === 1);
check("patterns: no sideways scroll", !(await overflow()));
await shot("patterns");
await btn("Save").click();
await page.getByText("Not saved: the app has no encryption key yet.").waitFor();
check("ratings sent", sent.some((s) => s.url.endsWith("/api/brain/behaviors") && JSON.parse(s.body).data.time_blindness === 5));
await hub();

// Tools sweep: goes to tools_registry (no key needed).
await page.getByRole("button", { name: /^Tools you started/ }).click();
await heading("Tools you started").waitFor();
await page.getByLabel("One per line, or split with commas", { exact: true }).fill("Brain check tool, Morning walks");
await btn("Add to my tools").click();
await page.getByText("Added.").waitFor();
check("tools listed", (await page.locator("ul li").allInnerTexts()).includes("Brain check tool"));
await shot("tools");
// Crisis words stop before anything is sent.
const before = sent.length;
await page.getByLabel("One per line, or split with commas", { exact: true }).fill("I want to kill myself");
await btn("Add to my tools").click();
await page.getByText("I am glad you told me.").waitFor();
await auditBoth(page, "brain-care");
check("crisis words show the care card", true);
check("crisis: nothing sent", sent.length === before);
await btn("Back").click();
await heading("Your days and your brain").waitFor();
check("the tools door shows the tool", await page.getByRole("button", { name: /Brain check tool/ }).isVisible());
await page.getByRole("button", { name: /^ADHD screener/ }).click();
await page.waitForTimeout(300);
check("screener link opens #asrs/brain", (await page.evaluate(() => location.hash)) === "#asrs/brain");
await btn("Close").click();
await page.waitForTimeout(300);
check("screener Close goes back to #brain", (await page.evaluate(() => location.hash)) === "#brain");
await heading("Your days and your brain").waitFor();
await btn("Close").click();
await page.waitForTimeout(300);
check("Close goes home", (await page.evaluate(() => location.hash)) === "");

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `brain-check: ${failed} failed` : "brain-check: all passed");
if (failed) process.exitCode = 1;
