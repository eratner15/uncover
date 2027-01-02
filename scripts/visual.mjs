// Compare gate captures to reviewed PNGs. A normal run never changes docs/screens.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { PNG } from "pngjs";

function files(dir) {
  const names = readdirSync(dir, { withFileTypes: true }).filter(f => f.name.endsWith(".png"));
  for (const f of names) {
    if (!f.isFile() || !/^[\w.-]+\.png$/.test(f.name)) throw new Error(`Invalid capture: ${f.name}`);
  }
  return new Set(names.map(f => f.name));
}

// Paint all changed pixels pink. Use the union of the canvases so resized
// screenshots get a useful diff, even for a one-pixel change in page height.
function difference(before, after, path) {
  const a = PNG.sync.read(before);
  const b = PNG.sync.read(after);
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const diff = new PNG({ width, height });
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * a.width + x) * 4;
      const j = (y * b.width + x) * 4;
      const k = (y * width + x) * 4;
      const oldPixel = x < a.width && y < a.height;
      const newPixel = x < b.width && y < b.height;
      if (oldPixel !== newPixel || (oldPixel && a.data.readUInt32LE(i) !== b.data.readUInt32LE(j))) {
        diff.data.writeUInt32LE(0xff0088ff, k);
        count++;
      } else {
        const gray = oldPixel ? 24 + Math.round(b.data[j + 1] / 2) : 24;
        diff.data[k] = diff.data[k + 1] = diff.data[k + 2] = gray;
        diff.data[k + 3] = 255;
      }
    }
  }
  if (!count) return null;
  writeFileSync(path, PNG.sync.write(diff, { deflateLevel: 1, filterType: 0 }));
  const size = p => `${p.width}×${p.height}`;
  return `${count} pixel${count === 1 ? "" : "s"} (${(100 * count / (width * height)).toFixed(3)}%)` +
    (size(a) === size(b) ? "" : ` • ${size(a)} to ${size(b)}`);
}

export function compare(baseline, out, { approve, prune, report, only = [] } = {}) {
  baseline = realpathSync(baseline);
  out = realpathSync(out);
  if (baseline === out) throw new Error("Use a separate capture directory. Never capture over the baseline.");
  if ((prune && !approve) || (approve && report)) throw new Error("Use --prune only with --approve. Use --report alone.");
  if (only.length && !approve) throw new Error("Use --only with --approve.");
  const expected = files(baseline);
  const actual = files(out);
  if (!actual.size) throw new Error("No PNG captures. Check OUT.");
  const dir = out + "-diff";
  mkdirSync(dir, { recursive: true });
  const changes = [];
  for (const name of [...new Set([...expected, ...actual])].sort()) {
    const source = join(out, name);
    const target = join(baseline, name);
    if (!actual.has(name)) {
      changes.push({ name, status: "missing" });
    } else if (!expected.has(name)) {
      PNG.sync.read(readFileSync(source)); // Reject partial or corrupt additions.
      changes.push({ name, status: "new" });
    } else {
      const a = readFileSync(target);
      const b = readFileSync(source);
      if (a.equals(b)) continue;
      const detail = difference(a, b, join(dir, name));
      if (detail) changes.push({ name, status: "changed", detail });
    }
  }

  const title = `${changes.length} differences • ${actual.size} captures • ${expected.size} baselines`;
  console.log(title);
  const rows = changes.map(({ name, status, detail }) => {
    const label = `${status} ${name} ${detail ?? ""}`.trim();
    console.log(label);
    const panel = (folder, text) => {
      const url = pathToFileURL(join(folder, name)).href;
      return `<figure><figcaption>${text}</figcaption><a href="${url}"><img loading="lazy" src="${url}" alt="${text}"></a></figure>`;
    };
    return `<h2>${label}</h2><section>${status === "new" ? "" : panel(baseline, "Approved")}
      ${detail ? panel(dir, "Difference") : ""}${status === "missing" ? "" : panel(out, "Current")}</section>`;
  });
  const index = join(dir, "index.html");
  writeFileSync(index, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Uncover visual review</title><style>body{font:16px system-ui;background:#181818;color:white}
    section{display:flex;gap:8px}figure{margin:0;flex:1;max-width:390px}img{width:100%}h2{font-size:1rem;overflow-wrap:anywhere}</style>
    <h1>${title}</h1><p>Pink marks changed pixels. Tap a panel for full size.</p>${rows.join("\n")}</html>`);
  console.log(`Visual review: ${index}`);
  if (approve) {
    for (const name of only) {
      if (!changes.some(c => c.name === name)) throw new Error(`No pending change for ${name}`);
    }
    const selected = only.length ? changes.filter(c => only.includes(c.name)) : changes;
    if (!prune && selected.some(c => c.status === "missing")) throw new Error("Missing captures. Restore coverage or explicitly approve removal with --prune.");
    for (const { name, status } of selected) {
      const target = join(baseline, name);
      if (status === "missing") unlinkSync(target);
      else copyFileSync(join(out, name), target);
    }
    console.log(`Approved ${selected.length} of ${changes.length}. Review git status before committing.`);
    return true;
  }
  if (changes.length) console.log(`After review: npm run visual:approve -- ${JSON.stringify(out)}`);
  return changes.every(c => report && c.status === "changed");
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { only: { type: "string", multiple: true }, approve: { type: "boolean" }, prune: { type: "boolean" }, report: { type: "boolean" } },
  });
  const out = positionals[0] ?? process.env.OUT;
  if (!out || positionals.length > 1) throw new Error("Usage: npm run visual -- <capture-directory>");
  const baseline = fileURLToPath(new URL("../docs/screens/", import.meta.url));
  if (!compare(baseline, out, values)) process.exitCode = 1;
}
