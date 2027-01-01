import { beforeEach, describe, expect, test } from "vitest";
import { decryptField, emailLookupHashes, encryptField } from "../../convex/invLib/fieldCrypto";
import { CODE_ALPHABET, hashToken, looksLikeToken, newCode, newToken, normalizeCode, sameSecret } from "../../convex/invLib/tokens";

const KEY1 = `1:${btoa("a".repeat(32))}`;
const KEY2 = `2:${btoa("b".repeat(32))}`;
const ref = { table: "invContacts", cryptoId: "abc", field: "phone" };
beforeEach(() => { process.env.DATA_KEY = KEY1; });

describe("field encryption", () => {
  test("round trips, and never repeats a ciphertext", async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) seen.add(await encryptField("555-0100", ref));
    expect(seen.size).toBe(50);
    for (const c of seen) { expect(c).not.toContain("555-0100"); expect(await decryptField(c, ref)).toBe("555-0100"); }
  });
  test("a value moved to another record, field or table can't be read", async () => {
    const c = await encryptField("555-0100", ref);
    for (const other of [{ ...ref, cryptoId: "abd" }, { ...ref, field: "name" }, { ...ref, table: "invUsers" }]) {
      await expect(decryptField(c, other)).rejects.toThrow();
    }
  });
  test("a changed value can't be read", async () => {
    const [v, iv, data] = (await encryptField("555-0100", ref)).split(".") as [string, string, string];
    await expect(decryptField([v, iv, (data[0] === "A" ? "B" : "A") + data.slice(1)].join("."), ref)).rejects.toThrow();
  });
  test("old values stay readable after a rotation; the new key is used for new ones", async () => {
    const old = await encryptField("old", ref);
    process.env.DATA_KEY = `${KEY2},${KEY1}`;
    expect(await decryptField(old, ref)).toBe("old");
    expect(await encryptField("new", ref)).toMatch(/^2\./);
    process.env.DATA_KEY = KEY2;
    await expect(decryptField(old, ref)).rejects.toThrow();
  });
  test.each([undefined, "", "plain", "1:short", `1:${btoa("x".repeat(16))}`, `${KEY1},${KEY1}`])("refuses a missing or bad key (%#)", async (key) => {
    if (key === undefined) delete process.env.DATA_KEY; else process.env.DATA_KEY = key;
    await expect(encryptField("555-0100", ref)).rejects.toThrow();
    await expect(emailLookupHashes("a@example.com")).rejects.toThrow();
  });
});

describe("tokens", () => {
  test("have 256 bits and don't repeat", () => {
    const all = Array.from({ length: 200 }, newToken);
    expect(new Set(all).size).toBe(200);
    expect(all.every(looksLikeToken)).toBe(true);
  });
  test("a hash for one purpose doesn't match another", async () => {
    expect(await hashToken("tv", "x")).not.toBe(await hashToken("team", "x"));
  });
  test("codes use only easy characters and forgive typing", () => {
    for (let i = 0; i < 50; i++) expect([...newCode(6)].every((c) => CODE_ALPHABET.includes(c))).toBe(true);
    expect(normalizeCode(" ab-cd 23 ")).toBe("ABCD23");
  });
  test("sameSecret", async () => {
    expect(await sameSecret("abc", "abc")).toBe(true);
    expect(await sameSecret("abc", "abd")).toBe(false);
    expect(await sameSecret("abc", "")).toBe(false);
  });
});
