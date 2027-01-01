import { expect, test } from "vitest";
import { checkLocalOwner } from "../../scripts/local-only.ts";
import { readLocalOwner } from "../../src/features/invitational/accounts/localOwner.ts";

const raw = JSON.stringify({ email: "owner@example.com", password: "made up" });
test("the no-sign-in owner works only at an address on this computer", () => {
  expect(readLocalOwner(raw, "127.0.0.1")).toEqual({ email: "owner@example.com", password: "made up" });
  for (const host of ["some-animal-123.convex.site", "127.0.0.1.example.com", "192.168.1.5", ""]) expect(readLocalOwner(raw, host)).toBeNull();
  for (const bad of [undefined, "", "{", "{}", '{"email":"a"}']) expect(readLocalOwner(bad, "localhost")).toBeNull();
});
test("a build for an online backend refuses it", () => {
  const build = (VITE_CONVEX_URL?: string) => () => { checkLocalOwner({ VITE_LOCAL_OWNER: raw, VITE_CONVEX_URL }); };
  expect(build("http://127.0.0.1:3210")).not.toThrow();
  for (const url of ["https://some-animal-123.convex.cloud", "http://127.0.0.1.example.com", "", undefined]) expect(build(url)).toThrow(/skips sign-in/);
  expect(() => { checkLocalOwner({ VITE_CONVEX_URL: "https://some-animal-123.convex.cloud" }); }).not.toThrow();
});
