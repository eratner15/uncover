// Bundles the front end with esbuild: every web/src/pages/<name>.ts becomes web/public/js/<name>.js.
// Usage: npm run build:web        (add --watch to rebuild on change)
import { build, context, type BuildOptions } from "esbuild";
import { readdirSync } from "node:fs";
import { join } from "node:path";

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
}
