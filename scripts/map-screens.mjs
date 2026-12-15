import { auditedShot, auditBoth } from "./state-audit.mjs";
// Playwright pass over Your Map v1 at 390 x 844 in dark and light. Saves docs/screens/map-*.png.
// Living map (M10 item 3): accept, swap and remove in the active 7; park, kill and absorb other threads, each with one
// confirm; north stars and "Your days and your brain"; glow and fade classes, and no animation with reduced motion.
// Usage: scripts/dev-reset.sh, then BASE=http://localhost:8788 node scripts/map-screens.mjs
// It plays First Uncover through the real API (sweep, cull, rank, go deep on 3), then opens Your map.
// The deeper read is mocked in the browser (no API key locally); the API path has unit tests.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
const SCALE = Number(process.env.SCALE ?? 2);
mkdirSync(OUT, { recursive: true });

const checks = [];
const check = (name, ok) => {
  checks.push(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) process.exitCode = 1;
};

async function act(body) {
  const r = await fetch(`${BASE}/api/onboarding`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${body.action}: ${r.status} ${await r.text()}`);
  return r.json();
}

// ---- Play First Uncover through the API.
const RATINGS = ["alive", "stuck", "parked", "alive", "dead", "stuck", "unsure", "alive", "parked", "stuck", "dead"];
const BLOCKERS = ["The next step is unclear", "It got boring after it stopped being new", "The next step is unclear"];
let s = await (await fetch(`${BASE}/api/onboarding`)).json();
for (let guard = 0; guard < 400 && s.step !== "home"; guard++) {
  if (s.step === "arrive") s = await act({ action: "arrive" });
  else if (s.step === "beliefs") s = await act({ action: "belief", id: s.belief.id, answer: "yes" });
  else if (s.step === "sweep") s = await act({ action: "sweep", id: s.thread.id, rating: RATINGS[s.num % RATINGS.length] });
  else if (s.step === "cull") s = await act({ action: "cull" });
  else if (s.step === "reveal") s = await act({ action: "reveal_seen" });
  else if (s.step === "tourney") s = await act({ action: "match", a: s.a.id, b: s.b.id, winner: s.a.id });
  else if (s.step === "ranked") s = await act({ action: "start_deep" });
  else if (s.step === "deep") {
    if (s.thread.rank > 3) { s = await act({ action: "pause" }); break; }
    const q = s.question;
    const option = q.key === "blockers" ? BLOCKERS[(s.thread.rank - 1) % 3] : q.opts[0];
    s = await act({ action: "deep", id: s.thread.id, key: q.key, option });
  } else if (s.step === "seven") s = await act({ action: "stop_after_seven" });
  else break;
}
check("First Uncover played to Home through the API", s.step === "home");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, reducedMotion: "reduce" });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

async function shot(name, full = false) {
  await page.waitForTimeout(400);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(page, { path: `${OUT}/map-${name}-${theme}.png`, fullPage: full });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
}
const btn = (name) => page.getByRole("button", { name, exact: true }).first();

await page.goto(BASE + "/");
await btn("Your map").waitFor();
await page.waitForTimeout(350);
const t0 = Date.now();
await btn("Your map").click();
await page.locator(".uc-map .sky").waitFor();
check(`map opens in under 2 s (${Date.now() - t0} ms)`, Date.now() - t0 < 2000);
check("37 stars", (await page.locator(".uc-map .star").count()) === 37);
check("closed stars are faded", (await page.locator(".uc-map .star.closed").count()) > 0);
check("active 7 has 7 rows", (await page.locator(".uc-map .seven").count()) === 7);
const thinkTexts = await page.locator(".uc-map .think p").allInnerTexts();
check("synthesis shows and every line says I think", thinkTexts.length > 0 && thinkTexts.every((t) => t.startsWith("I think")));
check("one experiment only", (await page.locator(".uc-map .think.exp").count()) === 1);
const text = await page.locator(".uc-map").innerText();
check("no streak, point or badge words", !/streak|points?\b|badge|in a row/i.test(text));
check("no em dashes", !/—/.test(text));
await shot("v1");
await shot("v1-full", true);

check("only the visible dot glows, not the full tap area", await page.locator(".uc-map .star.lit").evaluateAll(stars =>
  stars.length > 0 && stars.every(star => getComputedStyle(star).boxShadow === "none" && getComputedStyle(star, "::after").boxShadow !== "none")));
// Tap a star.
const star = page.locator(".uc-map .star.stalled").first();
const center = await star.boundingBox();
await page.mouse.click(center.x + center.width / 2, center.y + center.height / 2);
check("a tap selects the closest star", await star.getAttribute("aria-pressed") === "true");
await page.locator(".uc-map .detail").waitFor();
check("tapping a star shows its detail", await page.locator(".uc-map .detail").isVisible());
await shot("star");

// Deeper read without a key: plain reason, map stays.
await btn("Get a deeper read").scrollIntoViewIfNeeded();
await btn("Get a deeper read").click();
await page.getByText(/not available now/).waitFor();
check("no key: plain notice, plain map stays", (await page.locator(".uc-map .think").count()) > 0);

// Deeper read with a mocked Opus reply (shape from the API).
const real = await (await fetch(`${BASE}/api/map`)).json();
await page.route("**/api/map/synthesize", async (route) => {
  await new Promise((r) => setTimeout(r, 600));
  const map = {
    ...real,
    synthesis: {
      source: "opus",
      created_at: new Date().toISOString(),
      patterns: [
        { text: "I think you start fast and stall once the next step gets fuzzy.", evidence: "You named an unclear next step on two of your top three threads." },
        { text: "I think novelty pulls you more than finish lines do.", evidence: "One top thread stalled after it stopped being new." },
        { text: "I think letting go is easier for you than you expect.", evidence: "You closed threads in the cull without rescuing any." },
      ],
      stalls: real.active_seven.filter((t) => t.state === "stalled").slice(0, 3).map((t) => ({ thread_id: t.id, thread: t.name, reason: `I think ${t.name} costs you most because it ranks high and still does not move.` })),
      experiment: { text: "I think one change will help most: end each work block on your top thread by writing the next 2-minute step.", measure: "Days you ended with a written next step, out of 7." },
    },
  };
  await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, map }) });
});
await btn("Get a deeper read").click();
await page.getByText(/A deeper read of all your answers/).waitFor();
check("deeper read renders", (await page.locator(".uc-map .think").count()) >= 4);
check("after a deeper read the button says Read it again", await btn("Read it again").isVisible());
await page.evaluate(() => window.scrollTo(0, 0));
await shot("deeper", true);

// ---- Living map (M10 item 3).
const axeSource = createRequire(import.meta.url)("node:fs").readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
async function axe(scope) {
  await page.addScriptTag({ content: axeSource });
  return page.evaluate(async (sel) => {
    // @ts-ignore axe is injected above
    const out = await window.axe.run(document.querySelector(sel), { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }, rules: { "color-contrast": { enabled: false } } });
    return out.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  }, scope);
}
async function smallTaps(scope) {
  return page.evaluate((sel) => [...document.querySelectorAll(`${sel} button`)].filter((b) => {
    const r = b.getBoundingClientRect();
    return r.width > 0 && (r.height < 44 || r.width < 44);
  }).map((b) => b.textContent.trim()), scope);
}
async function openMapOn(pg) {
  await pg.goto(BASE + "/");
  await pg.getByRole("button", { name: "Your map", exact: true }).first().waitFor();
  await pg.waitForTimeout(350);
  await pg.getByRole("button", { name: "Your map", exact: true }).first().click();
  await pg.locator(".uc-map .sky").waitFor();
}
const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const sheet = page.locator(".sheet");
const confirmBtn = (name) => sheet.getByRole("button", { name, exact: true });

// Save north stars and one brain part through the API, so the Map shows them.
await fetch(`${BASE}/api/northstar/save`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stars: ["Portico has 5 paying clients.", "Finish the workday calm, not wired."] }) });
const brainSaved = (await (await fetch(`${BASE}/api/brain/transitions`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: ["bedtime", "start_deep"] }) })).json()).saved;
await openMapOn(page);
check("north stars show on the map", (await page.locator(".uc-map [data-sec=north] li").count()) === 2);
check(`brain summary shows when saved (saved=${brainSaved})`, brainSaved ? (await page.locator(".uc-map [data-sec=brain] li").count()) > 0 : (await page.locator(".uc-map [data-sec=brain]").count()) === 0);
check("active 7 rows each have Swap and Remove", (await page.locator(".uc-map .seven .acts button").count()) === 14);
const otherCount = await page.locator(".uc-map .other").count();
check(`other threads listed with Park, Kill and Absorb (${otherCount} shown)`, otherCount > 0 && (await page.locator(".uc-map .other").first().getByRole("button", { name: /^Kill / }).count()) === 1);
const small = await smallTaps(".uc-map");
check(`no tap target under 44 px on the map${small.length ? ` (${small.join(", ")})` : ""}`, small.length === 0);
check("no sideways scroll on the map", await noSideScroll());
await shot("living", true);

// Accept the set: one tap, one confirm.
await btn("Accept these 7").click();
await sheet.waitFor();
check("accept asks for one confirm", await confirmBtn("Accept").isVisible());
await shot("accept-sheet");
await confirmBtn("Accept").click();
await sheet.waitFor({ state: "detached" });
await page.getByText("You accepted this set.").waitFor();
check("accept saves the set", (await (await fetch(`${BASE}/api/map`)).json()).seven_status === "accepted");
{
  // Needs Evan N: one order everywhere. Home (I'm frozen list) now follows the accepted 7.
  const m = await (await fetch(`${BASE}/api/map`)).json();
  const fz = await (await fetch(`${BASE}/api/home/frozen`)).json();
  check("Home follows the accepted 7 order", fz.threads.slice(0, 3).map((t) => t.id).join() === m.active_seven.slice(0, 3).map((t) => t.id).join(), `${fz.threads.map((t) => t.id)} vs ${m.active_seven.map((t) => t.id)}`);
}

// Swap the 7th thread for another one: tap Swap, pick, confirm.
const before = (await (await fetch(`${BASE}/api/map`)).json());
const outT = before.active_seven[6];
await page.getByRole("button", { name: `Swap ${outT.name}`, exact: true }).click();
await sheet.waitFor();
check("swap confirm stays off until a thread is picked", await confirmBtn("Swap").isDisabled());
check("no tap target under 44 px in the swap sheet", (await smallTaps(".sheet")).length === 0);
check(`swap sheet has no axe violations`, (await axe(".sheet")).length === 0);
const pickName = (await sheet.locator("[role=radio]").first().locator("span").first().innerText()).trim();
await sheet.locator("[role=radio]").first().click();
await shot("swap-sheet");
await confirmBtn("Swap").click();
await sheet.waitFor({ state: "detached" });
await page.locator(".toast").waitFor();
let after = await (await fetch(`${BASE}/api/map`)).json();
check(`swap puts ${pickName} in and ${outT.name} out`, after.active_seven[6].name === pickName && after.others.some((o) => o.id === outT.id));

// Remove one: the list shrinks to 6 and offers Add.
const rmT = after.active_seven[5];
await page.getByRole("button", { name: `Remove ${rmT.name}`, exact: true }).click();
await auditBoth(page, "map-remove-sheet");
await confirmBtn("Remove").click();
await sheet.waitFor({ state: "detached" });
await page.getByText("Your active 6").waitFor();
check("remove leaves 6 and offers Add a thread", (await page.locator(".uc-map .seven").count()) === 6 && (await btn("Add a thread").isVisible()));

await btn("Add a thread").click();
await sheet.waitFor();
await auditBoth(page, "map-add-sheet");
await sheet.getByRole("button", { name: "Cancel" }).click();

// Cancel changes nothing.
await page.getByRole("button", { name: `Kill ${rmT.name}`, exact: true }).click();
await sheet.getByRole("button", { name: "Cancel" }).click();
check("cancel closes the sheet and keeps the thread", (await sheet.count()) === 0 && (await (await fetch(`${BASE}/api/map`)).json()).others.some((o) => o.id === rmT.id));

// Kill it: one tap, one confirm. Its star gets the fade class.
await page.getByRole("button", { name: `Kill ${rmT.name}`, exact: true }).click();
await shot("kill-sheet");
await confirmBtn("Kill").click();
await sheet.waitFor({ state: "detached" });
await page.locator(".toast").waitFor();
check("kill fades its star", (await page.locator(`.uc-map .star.closed.fading[data-id="${rmT.id}"]`).count()) === 1);
check("reduced motion: the fading star does not animate", (await page.locator(`.uc-map .star[data-id="${rmT.id}"]`).evaluate((el) => getComputedStyle(el).animationName)) === "none");
check("a thread with activity today glows", (await page.locator(".uc-map .star.lit").count()) > 0);

// Park the first other thread that is not parked.
after = await (await fetch(`${BASE}/api/map`)).json();
const parkT = after.others.find((o) => o.state !== "parked");
await page.getByRole("button", { name: `Park ${parkT.name}`, exact: true }).click();
await auditBoth(page, "map-park-sheet");
await confirmBtn("Park").click();
await sheet.waitFor({ state: "detached" });
after = await (await fetch(`${BASE}/api/map`)).json();
check(`park sets a review date (${parkT.name})`, !!after.others.find((o) => o.id === parkT.id)?.due);

// Absorb another other thread into the first thread of the 7.
const absT = after.others.find((o) => o.id !== parkT.id);
const intoT = after.active_seven[0];
await page.getByRole("button", { name: `Absorb ${absT.name}`, exact: true }).click();
await sheet.locator(`[data-pick="${intoT.id}"]`).click();
await shot("absorb-sheet");
await confirmBtn("Absorb").click();
await sheet.waitFor({ state: "detached" });
after = await (await fetch(`${BASE}/api/map`)).json();
const merges = await (await fetch(`${BASE}/api/merge`)).json();
check(`absorb merges ${absT.name} into ${intoT.name} (undo in Merge threads)`, !after.others.some((o) => o.id === absT.id) && merges.merged.length >= 1);
const living = await page.locator(".uc-map").innerText();
check("living map copy has no em dashes", !/—/.test(living));
check("no sideways scroll after changes", await noSideScroll());
check("map has no axe violations after changes", (await axe(".uc-map")).length === 0);

// With motion allowed, the glow and fade animate.
const moving = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
await openMapOn(moving);
check("with motion: a lit star animates", (await moving.locator(".uc-map .star.lit").first().evaluate((el) => getComputedStyle(el).animationName)).includes("uc-lit"));
check("with motion: a closed star fades out", (await moving.locator(`.uc-map .star[data-id="${rmT.id}"]`).evaluate((el) => getComputedStyle(el).animationName)) === "uc-fade");
await moving.close();
await page.evaluate(() => window.scrollTo(0, 0));
await shot("living-after", true);

await page.goto(BASE + "/");
await btn("Your map").waitFor();
await btn("Your map").click();
await page.locator(".uc-map .sky").waitFor();
await btn("Back").click();
await page.getByText("Today's one thing").waitFor();
check("Back returns to Home", true);

await page.goto(BASE + "/#map");
await page.locator(".uc-map .sky").waitFor();
await page.reload();
await page.locator(".uc-map .sky").waitFor();
check("direct link survives reload", new URL(page.url()).hash === "#map");
await page.goto(BASE + "/#uncover");
await page.getByRole("button", { name: /^Your map/ }).click();
await page.locator(".uc-map .sky").waitFor();
await btn("Back").click();
await page.getByRole("heading", { name: "Build path" }).waitFor();
check("Back returns to Uncover", new URL(page.url()).hash === "#uncover");

check(`no console errors (${errors.length})`, errors.length === 0);
console.log(checks.join("\n"));
if (errors.length) console.log(errors.join("\n"));
await browser.close();
