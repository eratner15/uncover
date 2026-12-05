// iPhone Safari regression (Evan, 2026-12-05): the install bar covered Save in First Uncover. Run on a fresh local DB.
//   BASE=http://localhost:8788 node scripts/iphone-check.mjs
import { createRequire } from "node:module"; const { chromium, devices } = createRequire(import.meta.url)("playwright");
const b = await chromium.launch(); const p = await b.newPage({ ...devices["iPhone 13"] });
p.on("console", m => m.type()==="error" && console.log("console:", m.text()));
p.on("response", r => r.url().includes("/api/") && r.request().method()==="POST" && console.log("POST", r.url(), r.status()));
await p.goto((process.env.BASE ?? "http://localhost:8788") + "/");
const tap = async (n) => { await p.getByRole("button", { name: n, exact: true }).first().tap({ timeout: 5000 }); await p.waitForTimeout(400); };
await p.getByRole("heading", { name: "Breathe with the circle." }).waitFor();
await tap("I'm here");
for (let i=0;i<4;i++) await tap("Yes");
console.log(await p.locator(".deck, .card").first().innerText());
await tap("Not quite");
await p.locator("textarea").fill("Cafecito is less it's 50% LCS 50% side projects that we need to generate revenue");
const save = p.getByRole("button", { name: "Save" });
await save.scrollIntoViewIfNeeded();
const bb = await save.boundingBox(); console.log("save box", bb);
console.log("hit:", await p.evaluate(([x,y]) => { const e=document.elementFromPoint(x,y); return e?.outerHTML.slice(0,150); }, [bb.x+bb.width/2, bb.y+bb.height/2 - (await p.evaluate(()=>0))]));

await save.tap(); await p.waitForTimeout(900);
const after = await p.locator(".card").first().innerText();
if (/25% Cafecito/.test(after)) { console.log("FAIL: Save did not move on"); process.exit(1); }
console.log("all passed");
await b.close();
