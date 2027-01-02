import { auditedShot } from "./state-audit.mjs";
// Coach in a box walk-through. Run on a local DB after First Uncover (gates run it after the morning check).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/coach-check.mjs
// Local dev has no Claude key, so the model reply is mocked in the browser. The API path has unit tests.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1) });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(page, { path: `${OUT}/coach-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const focus = await page.request.get(BASE + "/api/focus").then((r) => r.json());
const tid = focus.focus?.[0]?.id ?? focus.others?.[0]?.id;
let sent = null;
await page.route("**/api/coach/message", async (route) => {
  sent = JSON.parse(route.request().postData());
  await route.fulfill({ json: { conversation_id: null, stored: false, reply: "Pick one. The rest can wait in the idea inbox.\n\nWhich one would you be glad to finish today?", action: tid ? { kind: "focus", threadId: tid } : { kind: "reset" } } });
});
await page.goto(BASE + "/");
await page.getByText("Today's one thing").waitFor();
await page.getByRole("button", { name: /^Talk to your coach/ }).click();
await page.getByRole("heading", { name: /What do you/ }).waitFor();
check("quick starts show", await page.getByRole("button", { name: "Too many things" }).isVisible());
check("New hides before the first turn", !(await page.getByRole("button", { name: "New", exact: true }).isVisible()));
await shot("start");
await page.getByRole("button", { name: "Too many things" }).click();
await page.getByText("Which one would you be glad to finish today?").waitFor();
check("starter sends its text", sent?.text === "I have too many things in my head. Help me pick one." && sent?.starter === "too_many", JSON.stringify(sent));
const act = page.getByRole("button", { name: tid ? /^Start focus: / : "Take the 3-minute reset" }).last();
check("one action button shows", await act.isVisible());
check("starters hide after the first turn", !(await page.getByRole("button", { name: "Too many things" }).isVisible()));
await page.getByRole("textbox", { name: "Reply" }).fill("Zenith");
await shot("reply");
await page.getByRole("button", { name: "Send" }).click();
await page.waitForTimeout(400);
check("history goes with the next turn", sent?.text === "Zenith" && sent?.history?.length === 2, JSON.stringify(sent?.history));
check("New shows after the first turn", await page.getByRole("button", { name: "New", exact: true }).isVisible());
// A failed send must keep what he typed (E8): the server answers 500 once.
await page.route("**/api/coach/message", (route) => route.fulfill({ status: 500, json: { error: "x" } }), { times: 1 });
await page.getByRole("textbox", { name: "Reply" }).fill("Keep this text");
await page.getByRole("button", { name: "Send" }).click();
await page.getByText(/did not answer/).waitFor();
check("failed send keeps the typed text", (await page.getByRole("textbox", { name: "Reply" }).inputValue()) === "Keep this text");
await page.getByRole("textbox", { name: "Reply" }).fill("I want to kill myself");
await page.getByRole("button", { name: "Send" }).click();
check("crisis words show 988 and send nothing", (await page.getByRole("link", { name: "Call 988" }).isVisible()) && sent?.text === "Zenith");
await act.click();
check("action opens its screen", /#(focus\/start\/\d+|reset\/coach)$/.test(page.url()), page.url());
check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `${failed} failed` : "all passed");
if (failed) process.exitCode = 1;
