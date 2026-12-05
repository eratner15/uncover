// Restart kits walk-through (M2 item 4). Run on a local DB after First Uncover (the gates do).
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/restart-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York" });
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };
const shot = async (name) => {
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/restart-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const settle = () => page.waitForTimeout(400);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

await page.goto(BASE + "/");
await page.getByText("Today's one thing").waitFor();
await settle();
await page.getByRole("button", { name: "Restart a project" }).click();
await page.getByRole("heading", { name: "Where was I?" }).waitFor();
await settle();
const list = await page.evaluate(() => fetch("/api/restart").then((r) => r.json()));
check("list has open threads", list.threads.length > 0);
check("no sideways scroll on the list", !(await overflow()));
await shot("list");
const first = list.threads.find((t) => !t.ready) ?? list.threads[0];
await page.goto(`${BASE}/#restart/${first.id}`);
await page.getByText("Next step", { exact: true }).waitFor();
await settle();
await shot("empty");
await page.getByRole("button", { name: /Fill in the kit|Edit the kit/ }).click();
await page.getByRole("button", { name: "Save the kit" }).waitFor();
await settle();
const detail = await page.evaluate((id) => fetch(`/api/restart/${id}`).then((r) => r.json()), first.id);
await page.getByLabel("Folder on your computer").fill('~/Code/x" && rm -rf ~');
await page.getByRole("button", { name: "Save the kit" }).click();
await page.getByText(/quotes, \$ or backticks/).waitFor();
check("a folder with quotes is refused with a reason", true);
await page.getByLabel("Folder on your computer").fill(`~/Code/${detail.thread.slug}`);
await page.getByLabel("GitHub repo link").fill(`https://github.com/example/${detail.thread.slug}`);
await page.getByLabel("How to run it").fill("npm run dev");
await page.getByLabel("Last status, one line").fill("First screen works. Next: the import.");
check("no sideways scroll on the edit form", !(await overflow()));
await shot("edit");
await page.getByRole("button", { name: "Save the kit" }).click();
await page.getByRole("button", { name: "Copy restart command" }).waitFor();
await settle();
const cmd = await page.getByLabel("Resume command").innerText();
check("folder command shows", cmd === `cd "~/Code/${detail.thread.slug}" && claude --continue`, cmd);
await page.getByRole("button", { name: "Copy restart command" }).click();
await page.getByText(/Copied\. Paste it/).waitFor();
const clip = await page.evaluate(() => navigator.clipboard.readText());
check("clipboard holds the command", clip === cmd, clip);
await page.waitForTimeout(400);
const after = await page.evaluate((id) => fetch(`/api/restart/${id}`).then((r) => r.json()), first.id);
check("copy logs the restart", !!after.last_restart_at && after.thread.last_activity_at === after.last_restart_at);
check("tidy flags clear when the kit follows the convention", after.tidy.length === 0, JSON.stringify(after.tidy));
check("no sideways scroll on the kit", !(await overflow()));
await shot("kit");
await page.getByRole("button", { name: "Start a focus session on this" }).click();
await page.waitForFunction(() => location.hash.startsWith("#focus/start/"));
check("start focus opens the focus start for this thread", (await page.evaluate(() => location.hash)) === `#focus/start/${first.id}`);

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `restart-check: ${failed} failed` : "restart-check: all passed");
process.exit(failed ? 1 : 0);
