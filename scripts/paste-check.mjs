import { auditedShot } from "./state-audit.mjs";
// Paste import walk-through (M3 item 3): restart kit > paste a STATUS.md > read > fix > save > kit shows it.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/paste-check.mjs
// Local dev has no API key, so the plain parser drafts.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/paste-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const body = () => page.locator("body").innerText();

await page.goto(BASE + "/#restart");
await page.waitForFunction(() => /Where was I/.test(document.body.innerText), null, { timeout: 8000 });
const list = await page.evaluate(() => fetch("/api/restart").then((r) => r.json()));
const t = list.threads.find((x) => x.domain !== "LCS") ?? list.threads[0];
await page.goto(`${BASE}/#restart/${t.id}`);
await page.getByRole("button", { name: "Paste a STATUS.md or chat summary" }).click();
await page.getByRole("textbox", { name: "Pasted text" }).waitFor();
check("paste screen says the text is not kept", /The pasted text is not kept/.test(await body()));
await page.getByRole("button", { name: "Read it" }).click();
check("empty paste asks for text", /Paste some text first/.test(await body()));
await page.getByRole("textbox", { name: "Pasted text" }).fill("# STATUS\n\nLast updated: today. Sample report is drafted.\n\n## Next\n- [ ] Send the sample to one RIA\n\n## Blockers\n- Waiting on the logo\n");
await shot("empty");
await page.getByRole("button", { name: "Read it" }).click();
await page.getByRole("textbox", { name: "Next step" }).waitFor();
check("draft next step", (await page.getByRole("textbox", { name: "Next step" }).inputValue()) === "Send the sample to one RIA");
check("draft blocker", (await page.getByRole("textbox", { name: "What is in the way" }).inputValue()) === "Waiting on the logo");
check("draft status", /Sample report is drafted/.test(await page.getByRole("textbox", { name: "Where it stands" }).inputValue()));
check("no sideways scroll", !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
check("no em dashes", !(await body()).includes("—"));
await shot("draft");
await page.getByRole("textbox", { name: "Next step" }).fill("Send the sample to Ana's RIA");
await page.getByRole("button", { name: "Looks right. Save" }).click();
await page.waitForFunction((id) => location.hash === `#restart/${id}`, t.id, { timeout: 4000 });
await page.getByText(/Last status \(pasted, today\)/).waitFor({ timeout: 4000 }).then(() => check("kit shows the pasted status", true)).catch(() => check("kit shows the pasted status", false));
check("kit shows the fixed next step", /Send the sample to Ana's RIA/.test(await body()));
const d = await page.evaluate((id) => fetch(`/api/restart/${id}`).then((r) => r.json()), t.id);
check("event saved", d.events[0]?.summary.startsWith("Pasted status:"), JSON.stringify(d.events[0]));
await page.goto(`${BASE}/#restart/${t.id}/paste`);
await page.getByRole("textbox", { name: "Pasted text" }).fill("I want to kill myself");
await page.getByRole("button", { name: "Read it" }).click();
await page.getByText(/988/).first().waitFor({ timeout: 3000 }).then(() => check("crisis words show 988 care", true)).catch(() => check("crisis words show 988 care", false));
check("no console errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `FAILED ${failed}` : "all passed");
if (failed) process.exitCode = 1;
