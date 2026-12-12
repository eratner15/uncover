import { auditedShot } from "./state-audit.mjs";
// Edge-case walk-through of First Uncover (QA). Reruns from a fresh database. Does not change app code.
// Usage:
//   BASE=http://localhost:8790 node scripts/flow-check.mjs
// Options (env):
//   SEVEN=stop|keep     path on the "top 7" screen (default stop)
//   GAP=120             ms between the two taps of a human double tap (default 120)
//   STATE=<dir>         wrangler --persist-to dir; if set, gives thread 1 a very long name first (overflow test)
//   OUT=<dir>           where to write findings.json and screenshots (default /tmp/flow-check)
// Exit code 1 if any check fails. Prints one PASS/FAIL line per check.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE ?? "http://localhost:8790";
const OUT = process.env.OUT ?? "/tmp/flow-check";
const GAP = Number(process.env.GAP ?? 120);
const SEVEN = process.env.SEVEN ?? "stop";
mkdirSync(OUT, { recursive: true });

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

if (process.env.STATE) {
  const long = "A very long thread name that keeps going and going without a break Supercalifragilisticexpialidocious_extra_long_token_without_spaces";
  execFileSync("npx", ["wrangler", "d1", "execute", "uncover", "--local", "--persist-to", process.env.STATE, "--command", `UPDATE threads SET name = '${long}' WHERE id = (SELECT MIN(id) FROM threads WHERE domain != 'Self')`], { stdio: "ignore" });
}

const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
await context.grantPermissions(["microphone"], { origin: BASE });
const page = await context.newPage();
const errors = [];
const badResponses = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
page.on("requestfailed", (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
page.on("response", (r) => r.status() >= 400 && badResponses.push(`${r.status()} ${r.request().method()} ${r.url()}`));

const api = async () => (await page.request.get(BASE + "/api/onboarding")).json();
const post = async (body, contentType = "application/json") =>
  page.request.post(BASE + "/api/onboarding", { headers: { "content-type": contentType }, data: typeof body === "string" ? body : JSON.stringify(body) });
const key = (s) => {
  switch (s.step) {
    case "beliefs": return `beliefs:${s.belief.id}`;
    case "sweep": return `sweep:${s.thread.id}`;
    case "tourney": return `tourney:${s.a.id}-${s.b.id}`;
    case "deep": return `deep:${s.thread.id}:${s.question.key}`;
    default: return s.step;
  }
};
const btn = (name) => page.getByRole("button", typeof name === "string" ? { name, exact: true } : { name }).first();
async function tapLocator(loc) {
  const saved = page.waitForResponse((r) => r.url().includes("/api/onboarding") && r.request().method() === "POST", { timeout: 4000 }).catch(() => null);
  await loc.click();
  if (await saved) await page.waitForTimeout(350); // the app ignores taps for 300 ms after a new screen
}
const tap = (name) => tapLocator(btn(name));
/** Human double tap: two clicks at the same spot, GAP ms apart. Returns how many states moved. */
async function doubleTap(loc, gap = GAP, n = 2) {
  const box = await loc.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  for (let i = 0; i < n; i++) {
    await page.mouse.click(x, y);
    if (i < n - 1) await page.waitForTimeout(gap);
  }
  await page.waitForTimeout(400);
}
/** Reload and confirm the same step and item come back. */
async function reloadSame(label) {
  const before = key(await api());
  await page.reload();
  await page.waitForTimeout(400);
  const after = key(await api());
  const heading = await page.locator("h1,h2").first().textContent().catch(() => "");
  check(`reload keeps place: ${label}`, before === after, `${before} -> ${after}, heading "${heading}"`);
}
/** At 320 px wide, nothing should be wider than the screen. */
async function overflow(label) {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.waitForTimeout(100);
  const wide = await page.evaluate(() => {
    const out = [];
    const vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > vw) out.push(`page scrollWidth ${document.documentElement.scrollWidth}`);
    for (const el of document.querySelectorAll("#app *")) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > vw + 1 || r.left < -1) && getComputedStyle(el).position !== "absolute") out.push(`${el.tagName}.${el.className} "${(el.textContent ?? "").slice(0, 30)}" right=${Math.round(r.right)}`);
      else if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === "visible" && el.children.length === 0) out.push(`text overflows ${el.tagName} "${(el.textContent ?? "").slice(0, 30)}"`);
    }
    return out.slice(0, 5);
  });
  await auditedShot(page, { path: `${OUT}/w320-${label}.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  check(`no overflow at 320px: ${label}`, wide.length === 0, wide.join("; "));
}
/** Keyboard: Tab until a button with this name has focus, press Enter, confirm a save, report where focus lands. */
async function keyboard(label, name) {
  await page.locator("body").click({ position: { x: 1, y: 1 } }).catch(() => {});
  await page.evaluate(() => (document.activeElement)?.blur());
  let found = false;
  for (let i = 0; i < 25 && !found; i++) {
    await page.keyboard.press("Tab");
    found = await page.evaluate((n) => document.activeElement?.tagName === "BUTTON" && document.activeElement.textContent.trim().startsWith(n), name);
  }
  if (!found) return check(`keyboard reaches "${name}": ${label}`, false);
  const before = key(await api());
  const saved = page.waitForResponse((r) => r.url().includes("/api/onboarding") && r.request().method() === "POST", { timeout: 3000 }).catch(() => null);
  await page.keyboard.press("Enter");
  await saved;
  await page.waitForTimeout(350);
  const after = key(await api());
  const focus = await page.evaluate(() => document.activeElement?.tagName + (document.activeElement?.textContent ? ` "${document.activeElement.textContent.slice(0, 20)}"` : ""));
  check(`keyboard Tab+Enter saves: ${label}`, before !== after, `${before} -> ${after}`);
  check(`focus moves into new screen after save: ${label}`, !/^BODY/.test(focus), `activeElement ${focus}`);
}

// ---------- Arrive ----------
await page.goto(BASE + "/");
await page.waitForTimeout(500);
let s = await api();
if (s.step !== "arrive") throw new Error(`Needs a fresh database; step is ${s.step}`);
await reloadSame("arrive");
await overflow("arrive");
await doubleTap(btn("I'm here"));
s = await api();
check("double tap on I'm here lands on card 1", s.step === "beliefs" && s.num === 1, `step ${s.step} card ${s.num}`);

// ---------- Beliefs ----------
await reloadSame("beliefs");
await overflow("beliefs");
let n0 = (await api()).num;
await doubleTap(btn("Yes"), 0);
check("instant double tap on Yes counts once", (await api()).num === n0 + 1, `card ${n0} -> ${(await api()).num}`);
n0 = (await api()).num;
await doubleTap(btn("Yes"));
check(`human double tap (${GAP} ms) on Yes counts once`, (await api()).num === n0 + 1, `card ${n0} -> ${(await api()).num}`);
n0 = (await api()).num;
await doubleTap(btn("No"), GAP, 3);
check(`triple tap (${GAP} ms) on No counts once`, (await api()).num === n0 + 1, `card ${n0} -> ${(await api()).num}`);

// Not quite: empty Save refused, Escape, mic, typed correction.
const notQuiteId = (await api()).belief.id;
await tap("Not quite");
const box = page.getByRole("textbox");
await btn("Save").click();
await page.waitForTimeout(200);
const statusText = await page.getByRole("status").textContent();
check("empty correction refused with a message", (await api()).belief.id === notQuiteId && /something first/.test(statusText), statusText);
const backBtn = await page.getByRole("button", { name: /back|cancel/i }).count();
check("Not quite has a back or cancel control", backBtn > 0, `${backBtn} back/cancel buttons; status says "or go back"`);
await page.keyboard.press("Escape");
await page.waitForTimeout(150);
check("Escape leaves the correction panel", (await box.count()) === 0, "panel still open after Escape");
if ((await box.count()) === 0) {
  await page.waitForTimeout(350);
  await tap("Not quite"); // open the panel again for the mic and typed checks
}
// Mic: local dev has no Workers AI, so /api/voice answers 503. It must fail politely.
const mic = page.getByRole("button", { name: /^(Tap to talk|Listening)/ });
if (await mic.count()) {
  await mic.click();
  await page.waitForTimeout(800);
  await mic.click();
  await page.waitForTimeout(1200);
  const st = await page.getByRole("status").textContent();
  check("mic fails politely when voice is not set up", /Type it instead/.test(st) && (await box.isEditable()), st);
} else check("mic button shown", false, "canRecord() false");
await box.fill("It is closer to 55 / 30 / 15 right now.");
await tap("Save");
s = await api();
const bl = (await (await page.request.get(BASE + "/api/beliefs")).json()).beliefs.find((b) => b.id === notQuiteId);
check("typed correction saves and advances", s.belief?.id !== notQuiteId && bl?.status === "corrected", `belief ${notQuiteId} status ${bl?.status}`);

// Pause and resume mid-beliefs.
const pausedKey = key(await api());
await tap("Pause");
await page.reload();
await btn("Continue First Uncover").waitFor();
check("pause shows Continue First Uncover after reload", (await btn("Continue First Uncover").count()) === 1);
await overflow("home-paused");
await tap("Continue First Uncover");
check("resume returns to the same card", key(await api()) === pausedKey, `${pausedKey} -> ${key(await api())}`);
await keyboard("beliefs", "Yes");
while ((await api()).step === "beliefs") await tap("Yes");

// ---------- Sweep ----------
await reloadSame("sweep");
await overflow("sweep");
n0 = (await api()).num;
await doubleTap(btn("Dead"));
check(`human double tap on Dead counts once`, (await api()).num === n0 + 1, `thread ${n0} -> ${(await api()).num}`);
await keyboard("sweep", "Alive");
const pattern = ["alive", "stuck", "parked", "dead", "stuck", "alive", "unsure", "parked", "alive", "dead"];
const label = { alive: "Alive", stuck: "Stuck", parked: "Parked", dead: "Dead", unsure: /^Not sure/ };
for (let i = 0; (await api()).step === "sweep"; i++) await tap(label[pattern[i % pattern.length]]);

// ---------- Cull ----------
s = await api();
check("cull follows sweep", s.step === "cull", s.step);
await reloadSame("cull");
await overflow("cull");
const firstDead = s.dead[0];
const chip = page.locator(".chip").first();
await tapLocator(chip);
check("rescue marks the thread", (await api()).dead[0].rescued === true);
await tapLocator(chip);
check("un-rescue clears it", (await api()).dead[0].rescued === false);
await doubleTap(chip);
const afterDouble = (await api()).dead[0].rescued;
check("human double tap on a chip toggles once", afterDouble === true, `rescued=${afterDouble}`);
if (!afterDouble) await tapLocator(chip);
const dead = (await api()).dead;
const closing = dead.filter((d) => !d.rescued).length;
const contLabel = await page.locator(".btn.primary").textContent();
check("continue button counts closing threads", contLabel.includes(String(closing)) || closing === 0, `${contLabel} vs ${closing}`);
await keyboard("cull", contLabel.trim());

// ---------- Reveal ----------
s = await api();
check("reveal follows cull", s.step === "reveal", s.step);
const cs = s.constellation;
const exp = { alive: 0, stuck: 0, parked: 0, unsure: 0, closed: 0 };
for (const t of cs) t.closed ? exp.closed++ : exp[t.rating]++;
check("reveal counts match ratings (rescued dead = stuck)", JSON.stringify(exp) === JSON.stringify(s.counts) && exp.closed === closing, `${JSON.stringify(s.counts)} vs ${JSON.stringify(exp)}`);
const rescuedStar = cs.find((t) => t.id === firstDead.id);
check("rescued thread shows as stuck, not closed", rescuedStar.rating === "stuck" && !rescuedStar.closed, JSON.stringify(rescuedStar));
await reloadSame("reveal");
await overflow("reveal");
await tap("Rank what is left");

// ---------- Tourney ----------
s = await api();
const entrants = cs.filter((t) => !t.closed && t.rating !== "parked").length;
const cap = Math.min(2 * entrants, (entrants * (entrants - 1)) / 2);
check("tourney total is the cap", s.total === cap, `total ${s.total}, cap ${cap}, entrants ${entrants}`);
await reloadSame("tourney");
await overflow("tourney");
const seen = new Set();
let repeats = 0, matchCount = 0, stalePass = null, dblPass = null;
let prev = null;
while ((s = await api()).step === "tourney") {
  const pk = [s.a.id, s.b.id].sort().join("-");
  if (seen.has(pk)) repeats++;
  seen.add(pk);
  if (s.num !== matchCount + 1) check("match number increments by one", false, `num ${s.num} after ${matchCount}`);
  if (matchCount === 2 && prev) {
    // Stale pair (an old tab): must not add a match.
    await post({ action: "match", a: prev.a, b: prev.b, winner: prev.a });
    stalePass = (await api()).num === s.num;
  }
  if (matchCount === 3) {
    const before = s.num;
    await doubleTap(page.locator("button.card").first());
    const after = (await api()).num;
    dblPass = after === before + 1;
    check(`human double tap on a tourney card counts once`, dblPass, `match ${before} -> ${after}`);
    matchCount = after - 1;
    prev = null;
    continue;
  }
  if (matchCount === 5) { await keyboard("tourney", "Too close"); matchCount++; continue; }
  prev = { a: s.a.id, b: s.b.id };
  const choice = matchCount % 3;
  if (choice === 0) await tapLocator(page.locator("button.card").first());
  else if (choice === 1) await tapLocator(page.locator("button.card").nth(1));
  else await tap("Too close. Keep the top one.");
  matchCount++;
}
check("stale match pair is ignored", stalePass === true);
check("no repeated pairs", repeats === 0, `${repeats} repeats in ${seen.size} pairs`);
check("tourney ends at the cap and moves to ranked", s.step === "ranked", `${s.step}, ${seen.size} pairs seen on screen (cap ${cap})`);

// ---------- Ranked ----------
await reloadSame("ranked");
await overflow("ranked");
check("ranking lists every entrant", s.ranking.length === entrants, `${s.ranking.length} vs ${entrants}`);
await tap("Go deep on number 1");

// ---------- Deep: thread 1, every path ----------
await reloadSame("deep decide");
await overflow("deep-decide");
s = await api();
const t1 = s.thread.id;
await doubleTap(btn("Yes"));
s = await api();
check("human double tap on Decide Yes counts once", s.question.key === "next_step", `now on ${s.question.key}`);
if (s.question.key === "next_step") {
  await tap("Something else. I will say it.");
  const panels = await page.getByRole("textbox").count();
  await btn("Say more").click().catch(() => {});
  const panels2 = await page.getByRole("textbox").count();
  check("own answer and Say more do not stack two text boxes", panels2 <= 1, `${panels} then ${panels2} text boxes`);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForTimeout(150);
  check("empty own answer refused", (await api()).question.key === "next_step");
  await page.getByRole("textbox").first().fill("Email Jaime the draft.");
  await tapLocator(btn("Save"));
  const th = (await (await page.request.get(BASE + "/api/threads")).json()).threads.find((t) => t.id === t1);
  check("own next step saved", th.next_step === "Email Jaime the draft.", th.next_step);
}
s = await api();
if (s.question?.key === "why") {
  await tap("Say more");
  await page.getByRole("textbox").fill("Because it pays.");
  // Save while offline: the error must show and Save must work again once back online.
  await context.setOffline(true);
  await btn("Save").click();
  await page.waitForTimeout(400);
  await context.setOffline(false);
  const alert = await page.getByRole("alert").count();
  const enabled = await btn("Save").isEnabled();
  check("failed save shows an error and Save can be retried", alert > 0 && enabled, `alerts=${alert}, Save enabled=${enabled}`);
  if (enabled) await tapLocator(btn("Save"));
  else { await page.reload(); await page.waitForTimeout(300); await tap("Revenue"); }
}
await keyboard("deep goal", "First paying customer");
s = await api();
if (s.question?.key === "blockers") await tap("It is too big");
s = await api();
if (s.question?.key === "lives_in") await tap("A GitHub repo");
s = await api();
check("thread 1 reaches Anything else", s.question?.key === "anything", key(s));
await tap("Say more");
await page.getByRole("textbox").fill("Talk to Jaime before the next build.");
await tapLocator(btn("Save"));
s = await api();
check("thread 1 done after 7 answers", s.step === "deep" && s.thread.id !== t1 && s.question.key === "decide", key(s));
// Thread 2: Let go. Thread 3+: Park.
const t2 = s.thread.id;
await tap("No. Let it go.");
const th2 = (await (await page.request.get(BASE + "/api/threads")).json()).threads.find((t) => t.id === t2);
check("Let go closes the thread and moves on", th2.status === "killed" && (await api()).thread?.id !== t2, th2.status);
// Pause mid-deep, then resume.
const dk = key(await api());
await tap("Pause");
await tap("Continue First Uncover");
check("pause and resume mid-deep", key(await api()) === dk, `${dk} -> ${key(await api())}`);
{
  const before = (await api()).thread.rank;
  await doubleTap(btn("Not now. Park it."));
  const after = await api();
  check("human double tap on Park parks one thread", after.step === "deep" && after.thread.rank === before + 1, `rank ${before} -> ${after.thread?.rank ?? after.step}`);
}
while ((s = await api()).step === "deep") await tap("Not now. Park it.");

// ---------- Seven ----------
if (s.step === "seven") {
  await reloadSame("seven");
  await overflow("seven");
  if (SEVEN === "keep") {
    await tap("Keep going");
    s = await api();
    check("Keep going opens thread 8", s.step === "deep" && s.thread.rank === 8, key(s));
  } else {
    await tap("Stop here. Show my home.");
    // Home has a second request after the onboarding response. Its 300 ms
    // double-tap guard starts when Home renders, not when onboarding saves.
    await btn("Continue First Uncover").waitFor();
    await page.waitForTimeout(350);
    check("Stop here shows home with Continue", (await btn("Continue First Uncover").count()) === 1);
    await tap("Continue First Uncover");
    s = await api();
    check("Continue after stop opens thread 8", s.step === "deep" && s.thread.rank === 8, key(s));
  }
  while ((s = await api()).step === "deep") await tap("Not now. Park it.");
}
check("flow ends on home with First Uncover closed", s.step === "home" && !s.firstUncoverOpen, `${s.step} open=${s.firstUncoverOpen}`);
await page.reload();
await page.locator(".uc-home").waitFor();
check("home has no Continue button when finished", (await btn("Continue First Uncover").count()) === 0);
await overflow("home-finished");

// ---------- Bad API input ----------
const bad = [
  ["wrong content type", '{"action":"pause"}', "text/plain", 415],
  ["bad JSON", "{bad", "application/json", 400],
  ["JSON null body", "null", "application/json", 400],
  ["JSON array body", "[]", "application/json", 400],
  ["unknown action", { action: "nope" }, "application/json", 400],
  ["belief with wrong id", { action: "belief", id: 999999, answer: "yes" }, "application/json", 400],
  ["deep with wrong thread", { action: "deep", id: 999999, key: "decide", option: "Yes" }, "application/json", 400],
  ["deep with wrong key", { action: "deep", id: t1, key: "zzz" }, "application/json", 400],
  ["sweep with bad rating", { action: "sweep", id: t1, rating: "meh" }, "application/json", 400],
  ["match with string ids", { action: "match", a: "x", b: "y", winner: "x" }, "application/json", 400],
];
for (const [name, body, ct, want] of bad) {
  const r = await post(body, ct);
  check(`API ${name} -> ${want}`, r.status() === want, `got ${r.status()}`);
}

check("no page errors", errors.filter((e) => !/api\/voice|status of 405|status of 503|INTERNET_DISCONNECTED/.test(e)).length === 0, errors.join(" | "));
check("only expected failed responses", badResponses.every((r) => /api\/voice|api\/onboarding/.test(r)), badResponses.join(" | "));
writeFileSync(`${OUT}/findings.json`, JSON.stringify({ results, errors, badResponses }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed. Details in ${OUT}/findings.json`);
if (failed.length) process.exitCode = 1;
