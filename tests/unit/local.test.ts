import { expect, test } from "vitest";
import { isLocalTarget, localUrls } from "../../scripts/local-logic.ts";

test("starts in a new folder and in one that is already local", () => {
  expect(isLocalTarget("", {})).toBe(true);
  expect(isLocalTarget("# Deployment used by `npx convex dev`\nCONVEX_DEPLOYMENT=anonymous:anonymous-hq\n", {})).toBe(true);
  expect(isLocalTarget("CONVEX_DEPLOYMENT=anonymous-agent\n", {})).toBe(true);
});
test.each([
  ["a saved online project", "CONVEX_DEPLOYMENT=dev:some-animal-123 # team: x", {}],
  ["a production project", 'CONVEX_DEPLOYMENT="prod:some-animal-123"', {}],
  ["a deploy key in the terminal", "", { CONVEX_DEPLOY_KEY: "x" }],
  ["a saved deploy key", "CONVEX_DEPLOY_KEY=x", {}],
  ["a project in the terminal", "", { CONVEX_DEPLOYMENT: "dev:some-animal-123" }],
  ["a self-hosted server", "CONVEX_SELF_HOSTED_URL=https://example.com", {}],
])("refuses %s", (_name, settings, env) => { expect(isLocalTarget(settings, env)).toBe(false); });

test("uses the addresses only when both are on this computer", () => {
  const both = (cloud: string, site: string) => localUrls(`VITE_CONVEX_URL=${cloud}\nVITE_CONVEX_SITE_URL=${site}\n`);
  expect(both("http://127.0.0.1:3210", "http://127.0.0.1:3211")).toEqual({ cloud: "http://127.0.0.1:3210", site: "http://127.0.0.1:3211" });
  expect(both("https://some-animal-123.convex.cloud", "http://127.0.0.1:3211")).toBeNull();
  expect(both("http://127.0.0.1:3210", "http://127.0.0.1.example.com")).toBeNull();
  expect(localUrls("")).toBeNull();
});
