import { auditedShot, auditBoth } from "./state-audit.mjs";
// Weekly review walk-through (M2 item 3). Run on a local DB after First Uncover (the gates do).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/review-check.mjs
// Local dev has no API key, so step 3 shows the plain read from the numbers.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { sql } from "./local-fixture.mjs";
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
    await page.waitForTimeout(250); // let the .2s color change finish
    await auditedShot(page, { path: `${OUT}/review-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(400);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

// Age two open threads so step 2 has decisions to make (local database only).
sql("UPDATE threads SET last_activity_at = '2026-01-05T12:00:00Z' WHERE id IN (SELECT id FROM threads WHERE domain != 'Self' AND status IN ('unknown','active','stalled') ORDER BY id LIMIT 2)");
await page.goto(BASE + "/");
await page.getByText("Today's one thing").waitFor();
const before = await page.evaluate(() => fetch("/api/review").then((r) => r.json()));
check("review GET has a week label", /^\d{4}-W\d{2}$/.test(before.week), before.week);
await page.waitForTimeout(500);
const btn = page.getByRole("button", { name: /Weekly review/ });
const fuOpen = await page.getByRole("button", { name: "Continue First Uncover" }).isVisible();
const expectBtn = [5, 6, 0, 1].includes(before.weekday) && !before.done && !fuOpen;
check("Home shows Weekly review only Friday to Monday, after First Uncover", (await btn.isVisible()) === expectBtn, `weekday ${before.weekday}, first uncover open ${fuOpen}`);

// M4 item 2: one Snap kit catch this week, so the Catches card shows (plain counts, no score).
await page.evaluate(() => fetch("/api/snap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "about_to", seconds: 40, from: "home" }) }));
await page.goto(BASE + "/#review");
await page.getByRole("heading", { name: "Your week" }).waitFor();
await settle();
{ const card = page.locator("[data-catches]");
  check("step 1 shows the Catches card", await card.isVisible());
  check("Catches card counts the Snap kit catch", /1 catch with the Snap kit/.test(await card.innerText().catch(() => "")), await card.innerText().catch(() => "")); }
check("step 1 shows the time split line", await page.getByText("Time split, from focus sessions").isVisible());
check("no streak words", !/streak|in a row/i.test(await page.locator("body").innerText()));
check("step 1 lists the daily flows when any ran (friction review)", !(before.friction ?? []).some((f) => f.this_week.runs) || await page.getByText("How the daily flows went").isVisible());
check("no sideways scroll on step 1", !(await overflow()));
{ const t1 = await page.locator("body").innerText();
  check("step 1 counts of 1 take the singular", !/(^|\n)1\n(focus sessions|mornings|evening reviews|switches|resets)/.test(t1), (t1.match(/(^|\n)1\n.*/g) || []).join(" | ").replace(/\n/g, " "));
  check("step 1 says early or late in words, no signed minutes", !/[+-]\d+ min/.test(t1) && !/(^|\n)None\n/.test(t1), (t1.match(/.*[+-]\d+ min.*|(^|\n)None\n.*/) || [""])[0].trim()); }
await shot("week");
await page.getByRole("button", { name: /^Next/ }).click();
await settle();

if (before.triage.length) {
  await page.getByRole("heading", { name: "Decide" }).waitFor();
  await page.getByRole("button", { name: /^Shrink/ }).click();
  await page.getByRole("textbox", { name: "Next step" }).fill("");
  await page.getByRole("button", { name: "Save decision" }).click();
  check("shrink without a step asks for one", await page.getByText("Write the next step first.").isVisible());
  await page.getByRole("button", { name: /^Park/ }).click();
  check("park is the one selected", (await page.locator('[data-decision="park"]').getAttribute("aria-pressed")) === "true" && (await page.locator('[data-decision="shrink"]').getAttribute("aria-pressed")) === "false");
  await shot("decide");
  await page.getByRole("button", { name: "Save decision" }).click();
  await settle();
  const after = await page.evaluate(() => fetch("/api/review").then((r) => r.json()));
  check("park removed one thread from the list", after.triage.length === before.triage.length - 1, `${before.triage.length} -> ${after.triage.length}`);
  let skipFrom = 1;
  if (before.triage.length > 1) {
    // Decision Stack on the second thread: stakes, signal, values, options, commit (M3 item 6).
    await page.getByRole("button", { name: "Hard call? Use the Decision Stack" }).click();
    await page.getByText("Decision Stack · 1 of 5 · Stakes").waitFor();
    await auditBoth(page, "review-stakes");
    await page.getByRole("button", { name: "A lot. Hard to undo." }).click();
    await page.getByText("Decision Stack · 2 of 5 · Signal").waitFor();
    await auditBoth(page, "review-signal");
    await page.getByRole("button", { name: "Only my hunch so far." }).click();
    await page.getByText("Decision Stack · 3 of 5 · Values").waitFor();
    await auditBoth(page, "review-values");
    await page.getByRole("button", { name: "It proves a bigger idea" }).click();
    await page.getByText("Decision Stack · 4 of 5 · Options").waitFor();
    check("stack suggests park for a high-stakes hunch", /I think: Park\./.test(await page.locator("body").innerText()));
    check("no sideways scroll in the stack", !(await overflow()));
    await shot("stack-options");
    await page.locator('[data-stack-decision="park"]').click();
    await page.getByText(/Park it\. It comes back in 30 days\./).waitFor();
    await auditBoth(page, "review-park");
    await page.getByRole("button", { name: "Park it" }).click();
    await settle();
    const after2 = await page.evaluate(() => fetch("/api/review").then((r) => r.json()));
    check("stack park removed a second thread", after2.triage.length === before.triage.length - 2, `${before.triage.length} -> ${after2.triage.length}`);
    skipFrom = 2;
  }
  for (let i = skipFrom; i < before.triage.length; i++) {
    await page.getByRole("button", { name: "Skip this one" }).click();
    await settle();
  }
} else {
  console.log("SKIP no threads need a decision on this database");
}

await page.getByRole("heading", { name: "Coach's read" }).waitFor();
await page.getByText("One experiment for next week").waitFor();
await settle();
const obs = await page.locator(".card p").allInnerTexts();
check("three I think observations", obs.filter((t) => /^I think /.test(t)).length >= 3, JSON.stringify(obs));
check("plain read says why (no key on local)", await page.getByText(/Here is a plain read/).isVisible());
check("no em dashes on the read", !(await page.locator("body").innerText()).includes("—"));
check("no sideways scroll on step 3", !(await overflow()));
await shot("read");
await page.getByRole("button", { name: "Next" }).click();
await page.getByRole("heading", { name: "Close the week" }).waitFor();
await settle();
// M4 item 9: skill of the week. With none yet, one is suggested; he can pick another.
const skillCard = page.locator("[data-skill]");
check("skill of the week card shows", await skillCard.isVisible());
const pickSkill = page.getByRole("radiogroup", { name: "Pick one skill for this week" });
const suggestedSkill = await pickSkill.getByRole("radio", { checked: true }).innerText().catch(() => "");
check("a skill is suggested", suggestedSkill.length > 0, suggestedSkill);
await pickSkill.getByRole("radio", { name: "Check the facts" }).click();
check("no badge words in the skill card", !/badge|streak|points|level/i.test(await skillCard.innerText()));
await shot("close");
await page.getByRole("button", { name: "Close the week" }).click();
await page.getByText("Week closed.").waitFor();
await auditBoth(page, "review-week");
check("experiment starts", await page.getByText(/Your experiment starts now/).isVisible());
check("the skill starts and shows on Home", await page.getByText("Skill of the week: Check the facts. It shows on Home.").isVisible());
const done = await page.evaluate(() => fetch("/api/review").then((r) => r.json()));
check("week marked done", done.done === true);
// M11 item 1 (section 10.6.7): the week as one HTML page, opened from the closed screen.
const reportLink = page.getByRole("link", { name: "Open the week as a page" });
check("closed screen links the week as a page", await reportLink.isVisible());
check("save link downloads the page", ((await page.getByRole("link", { name: "Save the page" }).getAttribute("href")) ?? "").includes("download=1"));
const reportHref = await reportLink.getAttribute("href");
const rep = await page.evaluate(async (href) => { const r = await fetch(href); return { status: r.status, type: r.headers.get("content-type"), csp: r.headers.get("content-security-policy"), text: await r.text() }; }, reportHref);
check("report page is HTML with a strict policy", rep.status === 200 && /^text\/html/.test(rep.type ?? "") && /default-src 'none'/.test(rep.csp ?? ""), `${rep.status} ${rep.type}`);
check("report page says the week is closed, no script, no em dash", rep.text.includes("Week closed.") && !/<script/i.test(rep.text) && !rep.text.includes("—"));
{ const rp = await b.newPage({ viewport: { width: 390, height: 844 }, timezoneId: "America/New_York" });
  await rp.context().addCookies(await page.context().cookies());
  await rp.goto(BASE + reportHref);
  check("report page has no sideways scroll at 390 px", !(await rp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  await auditedShot(rp, { path: `${OUT}/review-report.png`, fullPage: true });
  await rp.close(); }
await page.getByRole("button", { name: "Back to Home" }).click();
await page.getByText("Today's one thing").waitFor();
await page.waitForTimeout(500);
if (!fuOpen) check("Home hides the button once the week is closed", !(await page.getByRole("button", { name: /Weekly review/ }).isVisible()));
const skillLine = page.getByRole("button", { name: "This week's skill: Check the facts" });
await skillLine.waitFor();
await skillLine.click();
await page.getByRole("heading", { name: "Check the facts." }).waitFor();
check("Home's skill line opens the skill", (await page.evaluate(() => location.hash)) === "#facts/home");

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `review-check: ${failed} failed` : "review-check: all passed");
if (failed) process.exitCode = 1;
