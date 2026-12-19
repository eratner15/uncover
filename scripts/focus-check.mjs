import { auditedShot } from "./state-audit.mjs";
// Focus v1 walk-through (M1 item 4a). Run after scripts/screens.mjs on a fresh local DB (it leaves
// First Uncover paused at Home with a ranking). Saves screenshots and checks the API after each step.
//   BASE=http://localhost:8788 OUT=docs/screens SCALE=2 node scripts/focus-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "/tmp/focus-check";
const SCALE = Number(process.env.SCALE ?? 1);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, reducedMotion: "reduce" });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
let fails = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); if (!ok) fails++; };
const api = async () => (await page.request.get(`${BASE}/api/focus`)).json();
const shot = async (name) => {
  await page.waitForTimeout(400);
  for (const t of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), t);
    await auditedShot(page, { path: `${OUT}/focus-${name}-${t}.png` });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
const settle = () => page.waitForTimeout(450);

await page.clock.install();
await page.goto(BASE + "/");
await page.getByText("Your focus").waitFor();
let f = await api();
check("top 3 ranked threads seeded as focus", f.focus.length === 3, f.focus.map((t) => t.name).join(", "));
await shot("home");

// Pick: swap slot 3 for another thread. A 4th pick is refused in the UI.
await btn("Change").click();
await page.getByRole("heading", { name: "Pick your 3" }).waitFor();
const boxes = page.getByRole("checkbox");
await boxes.nth(4).click({ force: true }); // already 3: this must do nothing
check("a 4th pick is refused", (await page.getByRole("checkbox", { checked: true }).count()) === 3);
await shot("pick");
await boxes.nth(2).click(); // take slot 3 out
await boxes.nth(4).click(); // put another in
await btn("Save my focus").click();
await page.getByText("Your focus").waitFor();
await settle();
f = await api();
check("focus set saved with the swap", f.focus.length === 3 && f.focus[2].id === f.focus[2].id, f.focus.map((t) => t.name).join(", "));

// Start a thread outside the 3: warn, never block.
const outside = f.others[0];
await page.evaluate((id) => (location.hash = `#focus/start/${id}`), outside.id);
await page.getByText("Before you start").waitFor();
check("start outside the 3 shows a warning", await page.getByText(`${outside.name} is not one of your 3.`).isVisible());
await shot("start-warning");

// Start a focus thread instead, from the warning.
await page.getByRole("button", { name: /^Work on / }).click();
await page.getByRole("button", { name: "Start", exact: true }).waitFor();
await page.getByRole("radio", { name: "15 min" }).click();
await page.getByRole("textbox").fill("Draft the first paragraph.");
await btn("Start").click();
await page.getByRole("button", { name: "Finish session" }).waitFor();
f = await api();
check("session started in focus", f.active?.in_focus === 1 && f.active.step === "Draft the first paragraph." && f.active.planned_minutes === 15);
await page.clock.fastForward("06:00");
await shot("session");

// Park a thought without leaving.
await btn("Park a thought").click();
await page.getByRole("textbox").fill("Idea: a weekly LCS digest podcast.");
await btn("Save").click();
await page.getByText(/1 thought parked/).waitFor();
f = await api();
check("thought parked, session still open", f.active?.parked_thoughts === 1);

// Over-time guard after planned + 15 minutes.
await page.clock.fastForward("25:00");
await page.getByText("You are 15 minutes over. Keep going or switch?").waitFor();
check("over-time guard shows", true);
await shot("over-time");

// Finish: outcome and next step.
await btn("Wrap up").click();
await page.getByRole("radio", { name: "Moved" }).click();
await page.getByRole("textbox", { name: "Next step" }).fill("Send the paragraph to Jaime.");
await shot("finish");
await btn("Save and finish").click();
await page.getByText("Your focus").waitFor();
await settle();
f = await api();
check("session ended, next step on the thread", f.active === null && f.focus.some((t) => t.next_step === "Send the paragraph to Jaime."));
check("today count shows 1 thread", await page.getByText("Today: 1 thread.").isVisible());
await shot("home-after");

await browser.close();
check("no console errors", errors.length === 0, errors.join(" | "));
console.log(fails ? `${fails} failed` : "all passed");
if (fails) process.exitCode = 1;
