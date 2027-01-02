import { describe, expect, test } from "vitest";
import { contentPolicy, jsonReply, securityHeaders } from "../../convex/invLib/headers";
import { checkLive, liveChecks } from "../../scripts/deploy/live-logic.ts";

const SITE = "https://x.convex.site";
const CLOUD = "https://x.convex.cloud";

describe("security headers", () => {
  test("the app may reach only itself and its own backend", () => {
    expect(contentPolicy("app", CLOUD)).toContain("connect-src 'self' https://x.convex.cloud wss://x.convex.cloud;");
    expect(contentPolicy("app", "http://127.0.0.1:3210")).toContain("connect-src 'self' http://127.0.0.1:3210 ws://127.0.0.1:3210;");
    for (const bad of [undefined, "", "nonsense", "javascript:alert(1)"]) expect(contentPolicy("app", bad)).toContain("connect-src 'self';");
  });
  test("the TV page may reach only itself", () => {
    expect(contentPolicy("tv", CLOUD)).toContain("connect-src 'self';");
    expect(contentPolicy("tv", CLOUD)).not.toContain("convex.cloud");
  });
  test("no policy has a loophole, and every reply has every header", () => {
    for (const kind of ["app", "tv", "data"] as const) {
      const policy = contentPolicy(kind, CLOUD);
      expect(policy).not.toMatch(/unsafe|\*|blob:|https?:(?!\/\/)/);
      for (const rule of ["default-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "object-src 'none'"]) expect(policy).toContain(rule);
      expect(securityHeaders(kind)).toMatchObject({
        "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow",
        "Cross-Origin-Opener-Policy": "same-origin",
      });
      expect(securityHeaders(kind)["Strict-Transport-Security"]).toBeDefined();
      expect(securityHeaders(kind)["Permissions-Policy"]).toContain("camera=()");
    }
  });
});

const page = (kind: "app" | "tv", body: string) => new Response(body, { headers: { ...securityHeaders(kind, CLOUD), "Content-Type": "text/html; charset=utf-8" } });
const good: Record<string, () => Response> = {
  "/": () => page("app", '<div id="root"></div><script type="module" crossorigin src="/assets/index-abc.js"></script>'),
  "/assets/index-abc.js": () => new Response("1", { headers: { "Content-Type": "text/javascript; charset=utf-8" } }),
  "/c": () => page("app", '<div id="root"></div><script type="module" crossorigin src="/assets/visit-abc.js"></script>'),
  "/tv": () => page("tv", "<p>TV</p>"),
  "/api/tv/pair/start": () => jsonReply({ code: "ABC234" }),
  "/api/health": () => jsonReply({ ok: true }),
  "/api/tv/board": () => jsonReply({}, 401),
};
function site(changes: Record<string, () => Response> = {}) {
  let time = 0;
  const asked: string[] = [];
  return {
    asked,
    tools: {
      fetch: (url: string) => { const path = url.slice(SITE.length); asked.push(path); return Promise.resolve({ ...good, ...changes }[path]!()); },
      sleep: (ms: number) => { time += ms; return Promise.resolve(); },
      now: () => time,
    },
    time: () => time,
  };
}
const problems = async (s: ReturnType<typeof site>) => (await checkLive(liveChecks(SITE, CLOUD), s.tools)).filter((r) => r.problem).map((r) => r.name);

describe("the live check", () => {
  test("passes a good site at once", async () => {
    const s = site();
    expect(await problems(s)).toEqual([]);
    expect(s.time()).toBe(0);
  });
  test.each([
    ["The app loads", { "/": () => new Response("<html>", { headers: { "Content-Type": "text/html" } }) }],
    ["The app loads", { "/assets/index-abc.js": () => jsonReply({}, 404) }],
    ["The visitors' website loads", { "/c": good["/"]! }],
    ["The TV page loads", { "/tv": good["/"]! }],
    ["A TV gets a pairing code", { "/api/tv/pair/start": () => jsonReply({ code: "abc" }) }],
    ["Health is good", { "/api/health": () => jsonReply({ ok: false }, 503) }],
    ["The board is closed without a token", { "/api/tv/board": () => jsonReply({ now: 1 }) }],
  ])("finds a problem: %s (%#)", async (name, changes) => {
    const s = site(changes);
    expect(await problems(s)).toEqual([name]);
    expect(s.time()).toBeLessThanOrEqual(60_000);
  });
  test("tries again, and repeats only what failed", async () => {
    let tries = 0;
    const s = site({ "/api/health": () => (++tries < 3 ? jsonReply({ ok: false }, 503) : jsonReply({ ok: true })) });
    expect(await problems(s)).toEqual([]);
    expect(s.asked.filter((p) => p === "/api/tv/pair/start")).toHaveLength(1);
  });
});
