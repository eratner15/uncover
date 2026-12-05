// Playwright pass over Your Map v1 at 390 x 844 in dark and light. Saves docs/screens/map-*.png.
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
    await page.screenshot({ path: `${OUT}/map-${name}-${theme}.png`, fullPage: full });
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

// Tap a star.
await page.locator(".uc-map .star.stalled").first().click();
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

await btn("Back").click();
await page.getByText("Today's one thing").waitFor();
check("Back returns to Home", true);

check(`no console errors (${errors.length})`, errors.length === 0);
console.log(checks.join("\n"));
if (errors.length) console.log(errors.join("\n"));
await browser.close();
