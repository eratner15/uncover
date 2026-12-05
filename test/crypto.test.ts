import { describe, expect, it } from "vitest";
import { decryptField, encryptField, importKey } from "../src/crypto";

const KEY = Buffer.alloc(32, 7).toString("base64");

describe("field encryption", () => {
  it("round-trips and never stores plaintext", async () => {
    const k = await importKey(KEY);
    const ct = await encryptField(k, "I always mess this up.");
    expect(ct.startsWith("v1:")).toBe(true);
    expect(ct).not.toContain("mess");
    expect(await decryptField(k, ct)).toBe("I always mess this up.");
  });

  it("uses a fresh IV each time", async () => {
    const k = await importKey(KEY);
    expect(await encryptField(k, "same")).not.toBe(await encryptField(k, "same"));
  });

  it("fails on tampering, a wrong key, or a missing key", async () => {
    const k = await importKey(KEY);
    const ct = await encryptField(k, "secret");
    const parts = ct.split(":");
    const bad = Buffer.from(parts[2]!, "base64");
    bad[0] = bad[0]! ^ 1;
    await expect(decryptField(k, `${parts[0]}:${parts[1]}:${bad.toString("base64")}`)).rejects.toThrow();
    const other = await importKey(Buffer.alloc(32, 9).toString("base64"));
    await expect(decryptField(other, ct)).rejects.toThrow();
    await expect(importKey(undefined)).rejects.toThrow(/not set/);
    await expect(importKey(Buffer.alloc(16).toString("base64"))).rejects.toThrow(/32 bytes/);
  });
});
