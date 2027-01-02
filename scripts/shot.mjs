// One local 390 x 844 screenshot. No running server or persistent database needed.
import { build } from "esbuild";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { resolve, basename, join } from "node:path";
import { tmpdir } from "node:os";
import { readdirSync } from "node:fs";

const { chromium } = createRequire(import.meta.url)("playwright");
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { theme: { type: "string", default: "dark" }, state: { type: "string", default: "default" } },
});
const { theme, state } = values;
if (positionals.length !== 1 || !["dark", "light"].includes(theme)) {
  throw new Error("Usage: npm run shot -- <route> [--theme dark|light] [--state name]");
}

const origin = "https://uncover.test";
const input = positionals[0];
const pages = ["/", "/evening", "/wins", "/breathe", "/settings"];
const alias = input === "home" ? "/" : pages.includes("/" + input) ? "/" + input : "#" + input;
const route = input.startsWith("/") || input.startsWith("#") ? input : alias;
const url = new URL(route, origin);
if (url.origin !== origin || (url.hash && url.pathname !== "/") || !pages.includes(url.pathname)) {
  throw new Error("Use an app route, for example /evening or '#brain'.");
}
const name = url.hash || url.pathname;
url.searchParams.set("theme", theme);

// Reuse the test database and the real API handler. Build both sides in memory to leave
// web/public, the service worker stamp, and any running gates completely untouched.
async function fixture() {
  const [api, web] = await Promise.all([
    build({
      stdin: { contents: 'export { makeD1 } from "./test/d1"; export { handle } from "./src/index";', resolveDir: process.cwd() },
      platform: "node", format: "esm", bundle: true, write: false,
      define: { __dirname: JSON.stringify(resolve("test")) },
    }),
    build({
      entryPoints: readdirSync("web/src/pages").filter(f => f.endsWith(".ts") && !f.endsWith(".test.ts")).map(f => "web/src/pages/" + f),
      outdir: "js", bundle: true, format: "esm", target: "es2022", write: false,
    }),
  ]);
  const { makeD1, handle } = await import("data:text/javascript;base64," + Buffer.from(api.outputFiles[0].contents).toString("base64"));
  const DB = makeD1();
  if (state !== "arrive") {
    DB.raw.prepare("INSERT INTO onboarding_progress (chapter, status, state) VALUES ('app', 'done', ?)").run(
      JSON.stringify(state === "paused" ? { paused: true } : { finished: true }),
    );
    DB.raw.exec(`
      UPDATE threads SET status='active', sweep_rating='alive', rank_position=id,
        focus_slot=CASE WHEN id <= 3 THEN id END, next_step='Open the draft and write one line.'
        WHERE id <= 6;
    `);
  }
  if (state === "empty") DB.raw.exec("UPDATE threads SET status='parked', focus_slot=NULL");
  const js = new Map(web.outputFiles.map(f => ["/js/" + basename(f.path), f.text]));
  return async (route) => {
    const req = route.request();
    const { pathname, origin: host } = new URL(req.url());
    if (host !== origin) return route.abort();
    if (pathname.startsWith("/api/") || pathname === "/health") {
      const request = new Request(req.url(), { method: req.method(), headers: req.headers(), body: req.postDataBuffer() });
      const response = await handle(request, { DB, ENVIRONMENT: "local" });
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
    }
    if (js.has(pathname)) return route.fulfill({ contentType: "text/javascript", body: js.get(pathname) });
    if (pathname === url.pathname) return route.fulfill({ path: "web/public" + (pathname === "/" ? "/index" : pathname) + ".html" });
    if (pathname === "/app.css" || pathname.startsWith("/icons/")) return route.fulfill({ path: "web/public" + pathname });
    return route.abort();
  };
}

// Pick a named state with the same controls the user taps. Wait for its visible result.
const button = (page, name) => page.getByRole("button", { name, exact: true }).first();
const open = (label, selector) => async page => {
  await button(page, label).click();
  const target = page.locator(selector).first();
  await target.waitFor();
  await target.scrollIntoViewIfNeeded();
};
const states = {
  "/": {
    arrive: () => {}, paused: () => {},
    empty: page => page.locator(".uc-home > .primary").filter({ hasText: "I'm frozen" }).waitFor(),
    adjust: async page => {
      await page.locator(".now-options summary").click();
      await page.locator(".now-options[open] button").first().waitFor();
    },
    capture: open("Tell me anything", "textarea"),
    frozen: open("I'm frozen", ".uc-home .stagger button"),
  },
  "#focus": { pick: () => {}, start: () => {} },
  "#coach": { talk: open("Talk", ".talk-btn") },
  "#brain": {
    ring: open(/^Your typical weekday/, "svg"),
    patterns: open(/^Your ADHD patterns/, "[role=radiogroup]"),
  },
  "#morning": {
    selected: async page => {
      for (const name of ["Energy: Good", "Sleep: 7 to 8 h", "Mood: Okay"]) {
        await page.getByRole("radio", { name, exact: true }).click();
      }
    },
  },
  "/evening": {
    card: async page => {
      await page.getByRole("textbox").fill("Rose was a walk. Thorn was a late train. Bud is the weekend.");
      await button(page, "Read it").click();
      await page.getByRole("heading", { name: "Here is your day." }).waitFor();
    },
  },
};
const actions = { feedback: open("Feedback", ".sheet"), ...states[name] };
if (state !== "default" && !Object.hasOwn(actions, state)) {
  throw new Error(`Unknown state for ${name}. See docs/design/SHOT.md.`);
}
// The focus picker and session setup have their own hashes.
if (name === "#focus") {
  if (state === "start") url.hash = "#focus/start/1";
  else url.hash = "#focus/pick";
}

const intercept = await fixture();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, colorScheme: theme, reducedMotion: "reduce",
    timezoneId: "America/New_York", serviceWorkers: "block",
  });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  await page.route("**/*", intercept);
  await page.goto(url.href, { waitUntil: "networkidle" });
  if (url.hash && await page.locator(".uc-home").count()) throw new Error("Unknown route or redirect to Home.");
  if (state !== "default") await actions[state](page);
  await page.evaluate(async t => {
    document.documentElement.dataset.theme = t;
    await document.fonts.ready;
  }, theme);
  if (errors.length) throw new Error(errors.join("\n"));
  const slug = route.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home";
  const file = join(process.env.OUT || join(tmpdir(), "uncover-shots"), `${slug}-${state}-${theme}.png`);
  await page.screenshot({ path: file, animations: "disabled" });
  console.log(file);
} finally {
  await browser.close();
}
