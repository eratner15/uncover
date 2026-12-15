import { auditedShot } from "./state-audit.mjs";
// Weekly review loops (M10 items 1 and 4). Run on a local DB after First Uncover (the gates do).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/review-loops-check.mjs
// Seeds (local database only): repeated thorns and roses, a parked thread whose 30 days are up, a past
// decision, a north star and an evening review skipped often enough to need keep, change or cut.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { sql } from "./local-fixture.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "/tmp/review-loops-check";
mkdirSync(OUT, { recursive: true });

const day = (n) => `date('now','-${n} days')`;
sql([
  // A new week to review (an earlier gate step may have closed this one).
  `DELETE FROM weekly_reviews`,
  `DELETE FROM friction_verdicts`,
  // Safe to run again: take back what an earlier run of this check accepted.
  `DELETE FROM experiments WHERE hypothesis LIKE '%"emails"%' OR hypothesis LIKE 'I think a shorter evening review%'`,
  `DELETE FROM playbook WHERE rule LIKE '%"beach"%'`,
  `INSERT INTO evening_reviews (date, rose, thorn) VALUES (${day(20)}, 'Beach walk with the kids', 'Emails all morning'), (${day(12)}, 'Beach at sunset', 'Email pile again'), (${day(5)}, 'Beach run', 'Emails ate the day')`,
  `UPDATE threads SET status = 'parked', decision_due_at = '2026-01-01T00:00:00.000Z' WHERE id = (SELECT id FROM threads WHERE domain != 'Self' AND status IN ('unknown','active','stalled') ORDER BY rank_position IS NULL, rank_position, id LIMIT 1)`,
  `INSERT INTO decisions (thread_id, week, stakes, signal, value, suggested, decision, commitment) SELECT id, '2026-W40', 'low', 'hunch', 'fun', 'kill', 'kill', 'Test the idea with one user first' FROM threads WHERE domain != 'Self' AND NOT EXISTS (SELECT 1 FROM decisions WHERE commitment = 'Test the idea with one user first') ORDER BY id DESC LIMIT 1`,
  `INSERT OR IGNORE INTO beliefs (subject, statement, confidence, status, group_label) VALUES ('self', 'Portico has 5 paying RIAs.', 'stated', 'confirmed', 'North star')`,
  `INSERT INTO friction_metrics (flow, skipped, date) VALUES ('evening_review', 1, ${day(1)}), ('evening_review', 1, ${day(2)}), ('evening_review', 1, ${day(3)}), ('evening_review', 1, ${day(8)}), ('evening_review', 1, ${day(9)}), ('evening_review', 1, ${day(10)})`,
].join("; "));

const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", serviceWorkers: "block" });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  (${detail})`}`); if (!ok) failed++; };
const shot = async (name) => {
  await page.waitForTimeout(300);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/review-loops-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const smallTaps = () => page.evaluate(() => [...document.querySelectorAll("button")].filter((el) => { const r = el.getBoundingClientRect(); return r.width && r.height && !el.classList.contains("text") && r.height < 44; }).map((el) => el.textContent));
const noDash = async (where) => check(`no em dashes (${where})`, !(await page.locator("body").innerText()).includes("—"));

await page.goto(BASE + "/#review");
await page.getByRole("heading", { name: "Your week" }).waitFor();
await page.waitForTimeout(400);
const stars = page.locator("[data-north-stars]");
check("north stars show at the top", await stars.isVisible() && /Portico has 5 paying RIAs\./.test(await stars.innerText()));
const firstCard = await page.locator(".screen > *").nth(1).getAttribute("data-north-stars");
check("north stars are the first card", firstCard === "", String(firstCard));
const thorn = page.locator("[data-pattern-thorn]");
const rose = page.locator("[data-pattern-rose]");
check("repeated thorn shows as an experiment", /"emails" was a thorn on 3 days/.test(await thorn.innerText().catch(() => "")), await thorn.innerText().catch(() => "none"));
check("repeated rose shows as a playbook rule", /"beach" was a rose on 3 days/.test(await rose.innerText().catch(() => "")), await rose.innerText().catch(() => "none"));
check("no sideways scroll on step 1", !(await overflow()));
check("tap targets 44 px or more", (await smallTaps()).length === 0, JSON.stringify(await smallTaps()));
await noDash("step 1");
await shot("week");
const expBefore = await page.evaluate(() => fetch("/api/playbook").then((r) => r.json()).then((j) => j.live));
await thorn.getByRole("button", { name: "Start this experiment" }).click();
await thorn.getByText(/Started\. It runs for 7 days\./).waitFor();
check("one tap starts the thorn experiment", true);
await rose.getByRole("button", { name: "Add to my playbook" }).click();
await rose.getByText(/Added to your playbook/).waitFor();
const expAfter = await page.evaluate(() => fetch("/api/playbook").then((r) => r.json()).then((j) => j.live));
check("one tap adds one playbook rule", expAfter === expBefore + 1, `${expBefore} -> ${expAfter}`);

// Decision log (read only), then back.
await page.getByRole("button", { name: "Decision log" }).click();
await page.getByRole("heading", { name: "Decision log" }).waitFor();
await page.locator("[data-decision-log] li").first().waitFor();
const log = await page.locator("[data-decision-log]").innerText();
check("decision log lists the past call", /Kill: /.test(log) && /Lesson: Test the idea with one user first/.test(log), log.slice(0, 200));
check("decision log has no inputs (read only)", (await page.locator("input, textarea").count()) === 0);
check("no sideways scroll on the log", !(await overflow()));
await noDash("decision log");
await shot("decisions");
await page.getByRole("button", { name: "Back to the review" }).click();
await page.getByRole("heading", { name: "Your week" }).waitFor();
check("patterns he took do not come back", !(await page.locator("[data-pattern-thorn], [data-pattern-rose]").count()));

// Triage: the parked thread asks keep parked, restart or kill.
await page.getByRole("button", { name: /^Next/ }).click();
await page.getByRole("heading", { name: "Decide" }).waitFor();
let restarted = false;
for (let i = 0; i < 20; i++) {
  if (await page.getByRole("heading", { name: "Coach's read" }).isVisible()) break;
  const due = page.locator("[data-parked-due]");
  if (await due.isVisible()) {
    check("parked thread asks the plain question", /^You parked this on [A-Z][a-z]+ \d+\. Keep it parked, restart it or kill it\?$/.test(await due.innerText()), await due.innerText());
    check("three choices: keep parked, restart, kill", (await page.locator("[data-decision]").count()) === 3);
    await page.getByRole("button", { name: /^Restart it/ }).click();
    await page.getByRole("textbox", { name: "Next step" }).fill("");
    await page.getByRole("button", { name: "Save decision" }).click();
    check("restart asks for a step", await page.getByText("Write the next step first.").isVisible());
    await page.getByRole("textbox", { name: "Next step" }).fill("Open the draft again");
    check("tap targets 44 px or more on triage", (await smallTaps()).length === 0, JSON.stringify(await smallTaps()));
    await shot("parked");
    await page.getByRole("button", { name: "Save decision" }).click();
    restarted = true;
  } else {
    const skip = page.getByRole("button", { name: /^(Skip this one|Not now\. Park it\.)$/ });
    await skip.click();
  }
  await page.waitForTimeout(400);
}
check("the due parked thread came back and was restarted", restarted);

await page.getByRole("heading", { name: "Coach's read" }).waitFor();
await page.getByRole("button", { name: "Next" }).click();
await page.getByRole("heading", { name: "Close the week" }).waitFor();
await page.getByRole("radiogroup", { name: "Keep, change or cut Evening review?" }).getByRole("radio", { name: "Change it" }).click();
await page.getByRole("button", { name: "Close the week" }).click();
await page.getByText("Week closed.").waitFor();
const change = page.locator("[data-change]");
check("a change verdict offers an experiment", /A shorter evening review helps\./.test(await change.innerText().catch(() => "")) && /You chose to change Evening review/i.test(await change.innerText().catch(() => "")), await change.innerText().catch(() => "none"));
check("no sideways scroll after close", !(await overflow()));
await noDash("close");
await shot("change");
check("the change says it replaces the open experiment (one at a time)", /One experiment at a time\. This replaces:/.test(await change.innerText().catch(() => "")), await change.innerText().catch(() => "none"));
await change.getByRole("button", { name: "Start this change" }).click();
await change.getByText(/Started\. It runs for 7 days\./).waitFor();
const after = await page.evaluate(() => fetch("/api/review").then((r) => r.json()));
check("the change offer is gone once started", (after.changes ?? []).length === 0);
const openExps = sql(`SELECT hypothesis FROM experiments WHERE verdict IS NULL AND replaced_at IS NULL`);
check("one experiment open at a time: the new one replaced the others", openExps.length === 1 && /shorter evening review/.test(openExps[0].hypothesis) && /shorter evening review/.test(after.open_experiment?.hypothesis ?? ""), JSON.stringify(openExps));

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `review-loops-check: ${failed} failed` : "review-loops-check: all passed");
if (failed) process.exitCode = 1;
