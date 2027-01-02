import { auditedShot } from "./state-audit.mjs";
// Chain analysis walk-through (M4 item 3). Local dev has no model key, so the draft is the hand-filled path.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/chain-check.mjs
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
    await page.waitForTimeout(250);
    await auditedShot(page, { path: `${OUT}/chain-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(400);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const body = () => page.locator("body").innerText();

// 1. Tell it.
await page.goto(BASE + "/#chain/snap");
await page.getByRole("heading", { name: "What happened?" }).waitFor();
await settle();
check("no sideways scroll on step 1", !(await overflow()));
await shot("tell");
await page.getByRole("textbox", { name: "What happened?" }).fill("At dinner Sam said I am always on my phone.");
await page.getByRole("button", { name: "Show the chain" }).click();

// 2. Check the chain.
await page.getByRole("heading", { name: "Here is the chain." }).waitFor();
await settle();
check("his words fill What set it off", (await page.getByRole("textbox", { name: "What set it off" }).inputValue()).startsWith("At dinner Sam said"));
check("cut point starts at Body", (await page.getByRole("radio", { name: "Body", exact: true }).getAttribute("aria-checked")) === "true");
check("no blame or score words", !/streak|score|points|fail|your fault/i.test(await body()));
await page.getByRole("textbox", { name: "Body", exact: true }).fill("Face got hot.");
await page.getByRole("textbox", { name: "What you did" }).fill("I yelled.");
await page.getByRole("radio", { name: "Thoughts", exact: true }).click();
check("the rule follows the cut point", /what I know for sure/.test(await page.getByRole("textbox", { name: "Your rule" }).inputValue()));
await page.getByRole("radio", { name: "Body", exact: true }).click();
check("no sideways scroll on step 2", !(await overflow()));
await shot("check");
await page.getByRole("button", { name: "Save the chain" }).click();

// 3. Done: the rule is in the playbook under Anger.
await page.getByRole("heading", { name: "You looked at it." }).waitFor();
await settle();
check("done names the cut point", /cut it at: body/.test(await body()));
check("therapist line shows once", ((await body()).match(/therapist/gi) ?? []).length === 1);
const pb = await page.evaluate(() => fetch("/api/playbook").then((r) => r.json()));
const anger = pb.groups.find((g) => g.category === "Anger");
check("rule saved to the playbook under Anger", !!anger?.rules.some((r) => /face gets hot/.test(r.rule)), JSON.stringify(pb.groups.map((g) => g.category)));
await shot("done");

// Crisis words stop the flow and show care.
// A full load (not a hash change after Home), so a slow Home boot cannot race the screen.
await page.goto(BASE + "/?fresh=1#chain");
await page.getByRole("heading", { name: "What happened?" }).waitFor();
await settle();
await page.getByRole("textbox", { name: "What happened?" }).fill("I want to hurt him");
await page.getByRole("button", { name: "Show the chain" }).click();
await page.getByText(/988/).first().waitFor();
check("crisis words show 988 care", true);

await b.close();
check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("chain: all passed");
