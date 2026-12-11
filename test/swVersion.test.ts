import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseShell, shellFile, shellHash, shellVersion, stampVersion } from "../scripts/sw-version";

const swSource = readFileSync(join(__dirname, "..", "web", "public", "sw.js"), "utf8");

describe("service worker version stamp", () => {
  it("reads the shell list from sw.js and maps urls to files", () => {
    const shell = parseShell(swSource);
    expect(shell).toContain("/");
    expect(shell).toContain("/js/app.js");
    expect(shellFile("/")).toBe("index.html");
    expect(shellFile("/offline")).toBe("offline.html");
    expect(shellFile("/breathe")).toBe("breathe.html");
    expect(shellFile("/js/app.js")).toBe("js/app.js");
    expect(shellFile("/icons/icon-192.png")).toBe("icons/icon-192.png");
  });

  it("hash is stable for the same files and changes when a shell file changes", () => {
    const a = shellHash([{ url: "/", bytes: "<html>1</html>" }, { url: "/app.css", bytes: "a{}" }]);
    expect(a).toMatch(/^uncover-[0-9a-f]{12}$/);
    expect(shellHash([{ url: "/", bytes: "<html>1</html>" }, { url: "/app.css", bytes: "a{}" }])).toBe(a);
    expect(shellHash([{ url: "/", bytes: "<html>2</html>" }, { url: "/app.css", bytes: "a{}" }])).not.toBe(a);
    // Moving bytes from one file to the next is a change too.
    expect(shellHash([{ url: "/", bytes: "<html>1</html>a" }, { url: "/app.css", bytes: "{}" }])).not.toBe(a);
  });

  it("stamps only the VERSION line and refuses a missing line or a bad value", () => {
    const out = stampVersion(swSource, "uncover-abc123def456");
    expect(out).toContain('var VERSION = "uncover-abc123def456";');
    expect(out.split("\n").length).toBe(swSource.split("\n").length);
    expect(stampVersion(out, "uncover-abc123def456")).toBe(out);
    expect(() => stampVersion("var X = 1;", "uncover-1")).toThrow(/VERSION line/);
    expect(() => stampVersion(swSource, 'x"; evil()')).toThrow(/Bad version/);
  });

  it("the committed sw.js has a stamped VERSION, not the old hand-edited one", () => {
    expect(swSource).toMatch(/var VERSION = "uncover-[0-9a-f]{12}";/);
    expect(swSource).not.toContain('"uncover-v2"');
  });

  it("computes a version from files on disk and fails if a shell file is missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "sw-"));
    const shell = parseShell(swSource);
    for (const url of shell) {
      const p = join(dir, shellFile(url));
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, `file ${url}`);
    }
    const v1 = shellVersion(dir, swSource);
    expect(shellVersion(dir, swSource)).toBe(v1);
    writeFileSync(join(dir, "app.css"), "changed");
    expect(shellVersion(dir, swSource)).not.toBe(v1);
    expect(() => shellVersion(join(dir, "nope"), swSource)).toThrow(/Shell file missing/);
  });
});
