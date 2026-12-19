import { auditedShot, auditBoth } from "./state-audit.mjs";
// Coach talk mode (Evan 2026-12-11: "add a voice too that I can talk to"). 390 x 844, dark and light.
// Chromium's fake mic plays a steady tone, so turns end with a tap. Local dev has no Workers AI, so the
// transcript, the coach reply and the coach voice are mocked; the speak route itself is tested in test/speak.test.ts.
//   BASE=http://localhost:8788 OUT=docs/screens node scripts/talk-check.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8788";
const OUT = process.env.OUT ?? "/tmp/talk-check";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.SCALE ?? 1), timezoneId: "America/New_York", reducedMotion: "reduce", serviceWorkers: "block", permissions: ["microphone"] });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  (${detail})`}`); if (!ok) failed++; };
const shot = async (name) => {
  await page.waitForTimeout(300);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await auditedShot(page, { path: `${OUT}/talk-${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
};
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

// A 0.3 s silent WAV for the coach voice.
const wav = (() => { const n = 13230, buf = Buffer.alloc(44 + n * 2); buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8); buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(44100, 24); buf.writeUInt32LE(88200, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40); return buf; })();
let transcript = "I feel stuck on the deck.";
let speakStatus = 200;
const calls = { voice: 0, message: 0, speak: 0 };
await page.route("**/api/voice?*", (r) => { calls.voice++; return r.fulfill({ json: { transcript } }); });
await page.route("**/api/coach/message", (r) => { calls.message++; return r.fulfill({ json: { reply: "Open the deck and write one slide title. What is the title?", action: null, conversation_id: null } }); });
await page.route("**/api/coach/speak", (r) => { calls.speak++; return speakStatus === 200 ? r.fulfill({ status: 200, contentType: "audio/wav", body: wav }) : r.fulfill({ status: speakStatus, json: { error: "budget" } }); });

await page.goto(BASE + "/#coach");
const talkBtn = page.getByRole("button", { name: "Talk", exact: true });
await talkBtn.waitFor();
check("coach has a Talk button", true);
await talkBtn.click();
const big = page.locator(".talk-btn");
await big.waitFor();
check("talk panel shows one big button", (await big.innerText()).includes("Tap to talk"));
const box = await big.boundingBox();
check("big button is at least 120 px", box.width >= 120 && box.height >= 120, JSON.stringify(box));
check("hands-free is on by default", (await page.getByRole("button", { name: "Hands-free" }).getAttribute("aria-pressed")) === "true");
check("says no audio is saved", await page.getByText("No audio is saved.", { exact: false }).isVisible());
check("talk: no sideways scroll", !(await overflow()));
await shot("idle");

// Turn 1: tap, talk, tap to finish. The reply is spoken, then hands-free listens again.
await big.click();
await page.getByText("Listening. Tap when done.").waitFor();
check("tap starts listening", (await big.getAttribute("data-phase")) === "listening");
await shot("listening");
await page.waitForTimeout(800);
await big.click();
await page.getByRole("log").getByText("I feel stuck on the deck.").waitFor();
check("what he said shows in the chat", true);
await page.getByRole("log").getByText("Open the deck and write one slide title.", { exact: false }).waitFor();
check("the coach reply shows in the chat", true);
await page.waitForFunction(() => document.querySelector(".talk-btn")?.getAttribute("data-phase") === "listening", null, { timeout: 8000 }).catch(() => undefined);
check("the reply was spoken by the coach voice", calls.speak === 1, String(calls.speak));
check("hands-free listens again after the reply", (await big.getAttribute("data-phase")) === "listening", await big.getAttribute("data-phase"));

// Turn 2: hands-free off and the coach voice is over budget: the device voice reads it, then it waits.
await page.getByRole("button", { name: "Hands-free" }).click();
check("hands-free turns off", (await page.getByRole("button", { name: "Hands-free" }).getAttribute("aria-pressed")) === "false");
speakStatus = 402;
transcript = "Deck title is Q4 plan.";
await page.waitForTimeout(500);
await big.click();
await page.getByRole("log").getByText("Deck title is Q4 plan.").waitFor();
await page.waitForFunction(() => document.querySelector(".talk-btn")?.getAttribute("data-phase") === "idle", null, { timeout: 15000 }).catch(() => undefined);
check("device voice fallback ends, then it waits for a tap", (await big.getAttribute("data-phase")) === "idle", await big.getAttribute("data-phase"));
check("two turns, two transcripts", calls.voice === 2 && calls.message === 2, JSON.stringify(calls));
await shot("chat");

// Crisis words in what he said: care card, talk mode ends, nothing goes to the coach.
transcript = "I want to kill myself";
const before = calls.message;
await big.click();
await page.waitForTimeout(500);
await big.click();
await page.getByText("I am glad you told me.").waitFor();
await auditBoth(page, "talk-care");
check("crisis words show the care card", true);
check("crisis: nothing sent to the coach", calls.message === before);
check("crisis: talk mode ends", (await page.locator(".talk-btn").count()) === 0);
await page.getByRole("button", { name: "Back", exact: true }).click();
check("Back gives the text box", (await page.getByRole("textbox").count()) === 1);

// Type instead returns to the text box; Talk is offered again.
await talkBtn.click();
await page.getByRole("button", { name: "Type instead" }).click();
check("Type instead gives the text box", (await page.getByRole("textbox").count()) === 1 && (await talkBtn.isVisible()));

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failed ? `talk-check: ${failed} failed` : "talk-check: all passed");
if (failed) process.exitCode = 1;
