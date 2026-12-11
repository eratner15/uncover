// Bundles the front end with esbuild: every web/src/pages/<name>.ts becomes web/public/js/<name>.js.
// Then it stamps the service worker VERSION in web/public/sw.js from a hash of the shell files (scripts/sw-version.ts).
// Usage: npm run build:web        (add --watch to rebuild on change; watch mode does not stamp)
import { build, context, type BuildOptions } from "esbuild";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { shellVersion, stampVersion } from "./sw-version.ts";

const root = join(import.meta.dirname, "..");
const pagesDir = join(root, "web", "src", "pages");
const entryPoints = readdirSync(pagesDir)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
  .map((f) => join(pagesDir, f));

const options: BuildOptions = {
  entryPoints,
  outdir: join(root, "web", "public", "js"),
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  sourcemap: true,
  logLevel: "info",
};

if (process.argv.includes("--watch")) {
  const ctx = await context(options);
  await ctx.watch();
} else {
  await build(options);
  const publicDir = join(root, "web", "public");
  const swPath = join(publicDir, "sw.js");
  const sw = readFileSync(swPath, "utf8");
  const version = shellVersion(publicDir, sw);
  const stamped = stampVersion(sw, version);
  if (stamped !== sw) writeFileSync(swPath, stamped);
  console.log(`sw.js VERSION = ${version}${stamped === sw ? " (unchanged)" : ""}`);
}
