import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PNG } from "pngjs";
import { compare } from "./visual.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "visual-test-"));
  t.after(() => rmSync(root, { recursive: true }));
  const before = join(root, "baseline");
  const after = join(root, "capture");
  mkdirSync(before);
  mkdirSync(after);
  function save(dir, name, width, height, pixel = 0) {
    const png = new PNG({ width, height });
    png.data.fill(255);
    png.data[0] = pixel;
    writeFileSync(join(dir, name), PNG.sync.write(png));
  }
  return { before, after, save };
}

test("pixel edits and resizing require review, approval updates only changed captures", t => {
  const { before, after, save } = fixture(t);
  save(before, "one.png", 2, 2);
  save(after, "one.png", 2, 2, 1);
  save(before, "two.png", 4, 2);
  save(after, "two.png", 3, 4);
  assert.equal(compare(before, after), false);
  assert.equal(compare(before, after, { report: true }), true);
  const diff = PNG.sync.read(readFileSync(join(after + "-diff", "two.png")));
  assert.deepEqual([diff.width, diff.height], [4, 4]);
  assert.equal(diff.data.readUInt32LE(3 * 4), 0xff0088ff);
  assert.match(readFileSync(join(after + "-diff", "index.html"), "utf8"), /one.png 1 pixel/);
  assert.equal(compare(before, after, { approve: true }), true);
  assert.equal(compare(before, after), true);
});

test("a missing screen blocks approval and cannot silently remove the baseline", t => {
  const { before, after, save } = fixture(t);
  save(before, "previous.png", 2, 3);
  assert.throws(() => compare(before, after, { approve: true, prune: true }), /No PNG/);
  assert.throws(() => compare(before, before), /separate/);
  save(after, "new.png", 2, 3);
  assert.equal(compare(before, after, { report: true }), false);
  assert.throws(() => compare(before, after, { approve: true }), /Missing/);
  assert.deepEqual(readdirSync(before), ["previous.png"]);
  assert.equal(compare(before, after, { approve: true, prune: true }), true);
  assert.deepEqual(readdirSync(before), ["new.png"]);
});

test("selective approval leaves unrelated screenshots alone", t => {
  const { before, after, save } = fixture(t);
  save(before, "timer.png", 2, 2);
  save(after, "timer.png", 2, 2, 1);
  save(after, "home.png", 1, 1);
  const timer = readFileSync(join(before, "timer.png"));
  assert.throws(() => compare(before, after, { approve: true, only: ["bad.png"] }), /No pending/);
  assert.equal(compare(before, after, { approve: true, only: ["home.png"] }), true);
  assert.deepEqual(readFileSync(join(before, "timer.png")), timer);
  assert.equal(compare(before, after), false);
});
