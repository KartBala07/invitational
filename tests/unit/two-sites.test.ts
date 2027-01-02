import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { expect, test } from "vitest";
import { isVisitorPath } from "../../convex/invLib/sites.ts";

/** Every file of ours that a page pulls in, straight away or later. */
function filesFrom(entry: string, seen = new Set<string>()): Set<string> {
  const file = [entry, `${entry}.tsx`, `${entry}.ts`].find((f) => { try { return readFileSync(f).length > 0; } catch { return false; } });
  if (!file || seen.has(file) || !/\.tsx?$/.test(file)) return seen;
  seen.add(file);
  for (const [, path] of readFileSync(file, "utf8").matchAll(/(?:from|import\()\s*"([.@]\/?[^"]*)"/g)) {
    if (path!.startsWith("@/")) filesFrom(resolve("src", path!.slice(2)), seen);
    else if (path!.startsWith(".")) filesFrom(resolve(dirname(file), path!), seen);
  }
  return seen;
}

test("the visitors' website holds none of the team's app", () => {
  const files = [...filesFrom(resolve("src/visit.tsx"))].map((f) => f.slice(resolve("src").length + 1));
  expect(files).toContain("features/invitational/public/CheckInPage.tsx");
  expect(files.filter((f) => /\/(accounts|eventday|queue|teams|tv)\/|StaffLayout|invitational\/routes/.test(f))).toEqual([]);
  for (const f of files) expect(readFileSync(resolve("src", f), "utf8"), f).not.toMatch(/["'`/](app|signin|join|setup)(\/|["'`#])/);
});

test("the server sends exactly the visitors' pages to their website", () => {
  const routes = [...readFileSync("src/features/invitational/visitorRoutes.tsx", "utf8").matchAll(/path="([^"]+)"/g)].map((m) => m[1]!);
  expect(routes.sort()).toEqual(["/c", "/event", "/register", "/t"]);
  expect(routes.every(isVisitorPath)).toBe(true);
  for (const path of ["/", "/app", "/app/teams", "/signin", "/join", "/setup", "/tv", "/events", "/c/x", "/toast"]) expect(isVisitorPath(path), path).toBe(false);
});

test("theme.js: a saved choice wins, otherwise it follows the device", () => {
  const look = (saved: string | null, deviceDark: boolean) => {
    let dark = false;
    const media = { matches: deviceDark, addEventListener: () => undefined };
    const window = { matchMedia: () => media, addEventListener: () => undefined };
    const document = { documentElement: { classList: { toggle: (_: string, on: boolean) => { dark = on; } } } };
    runInNewContext(readFileSync("public/theme.js", "utf8"), { window, document, localStorage: { getItem: () => { if (saved === "broken") throw new Error("off"); return saved; } } });
    return dark;
  };
  expect([look(null, false), look(null, true), look("system", true)]).toEqual([false, true, true]);
  expect([look("light", true), look("dark", false), look("broken", true)]).toEqual([false, true, true]);
});
