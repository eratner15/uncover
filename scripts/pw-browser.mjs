// Preload for browser scripts (loaded by gates.sh through NODE_OPTIONS when needed).
// The project pins Playwright. Some machines (cloud sessions) carry a different browser build.
// If the pinned Playwright has no browser of its own and PW_CHROMIUM names one, launch that one.
// Nothing changes on a machine where the pinned browser is installed.
import { existsSync } from "node:fs";
import { chromium } from "playwright";

const alt = process.env.PW_CHROMIUM;
if (alt && existsSync(alt) && !existsSync(chromium.executablePath())) {
  const launch = chromium.launch.bind(chromium);
  chromium.launch = (opts = {}) => launch({ executablePath: alt, ...opts });
}
