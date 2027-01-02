import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { MutationCtx } from "../../convex/_generated/server";
import { securityHeaders, type PageKind } from "../../convex/invLib/headers";
import { setup, type T } from "./setup";

const CLOUD = "https://test.convex.cloud";
const HTML = "text/html; charset=utf-8";
const FILES: Record<string, [type: string, body: string]> = {
  "/index.html": [HTML, "the app"],
  "/visit.html": [HTML, "the visitors' site"],
  "/tv.html": [HTML, "the tv"],
  "/assets/index-D3LP_ukt.js": ["text/javascript; charset=utf-8", "the script"],
  "/assets/tv-108d65aad3.js": ["text/javascript; charset=utf-8", "the tv script"],
  "/favicon.png": ["image/png", "icon"],
};
let t: T;
let storage = new Map<string, string>();

/** Put files in the hosting component's own tables, where the upload command leaves them. */
async function upload(files = FILES) {
  // convex-test can do this, but its types leave it out. The component's tables aren't in our schema either.
  const inside = t as unknown as { runInComponent: (name: string, fn: (ctx: MutationCtx) => Promise<void>) => Promise<void> };
  await inside.runInComponent("staticHosting", async (ctx) => {
    const db = ctx.db as unknown as { insert: (table: string, row: object) => Promise<string> };
    for (const [path, [contentType, body]] of Object.entries(files)) {
      const storageId = await ctx.storage.store(new Blob([body], { type: contentType }));
      storage.set((await ctx.storage.getUrl(storageId))!, body);
      await db.insert("staticAssets", { path, storageId, contentType, deploymentId: "test-build" });
    }
    await db.insert("deploymentInfo", { currentDeploymentId: "test-build", deployedAt: 1, spaFallback: true });
  });
}
function expectHeaders(reply: Response, kind: PageKind) {
  for (const [name, value] of Object.entries(securityHeaders(kind, CLOUD))) expect(reply.headers.get(name), name).toBe(value);
}

beforeEach(() => {
  t = setup();
  storage = new Map();
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    const body = storage.get(url);
    return Promise.resolve(new Response(body ?? "secret storage error", { status: body === undefined ? 404 : 200 }));
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("pages", () => {
  test.each([
    ["/", "the app", "app"], ["/index.html", "the app", "app"], ["/teams/9991", "the app", "app"], ["/signin", "the app", "app"],
    ["/c", "the visitors' site", "app"], ["/c/", "the visitors' site", "app"], ["/C", "the visitors' site", "app"], ["/t", "the visitors' site", "app"],
    ["/register", "the visitors' site", "app"], ["/event", "the visitors' site", "app"], ["/cc", "the app", "app"], ["/app/teams", "the app", "app"],
    ["/tv", "the tv", "tv"], ["/tv/", "the tv", "tv"], ["/TV", "the tv", "tv"], ["/%74v", "the tv", "tv"], ["/tv.html", "the tv", "tv"], ["/tvs", "the app", "app"],
  ] as const)("%s", async (path, body, kind) => {
    await upload();
    const reply = await t.fetch(path);
    expect(reply.status).toBe(200);
    expect(await reply.text()).toBe(body);
    expect(reply.headers.get("Content-Type")).toBe(HTML);
    expect(reply.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    expectHeaders(reply, kind);
  });
});

test("files with a content hash are kept for good, others are checked each time", async () => {
  await upload();
  // The TV fetches its new files before it reloads. Kept, they also survive a network that drops just then.
  expect((await t.fetch("/assets/tv-108d65aad3.js")).headers.get("Cache-Control")).toContain("immutable");
  const script = await t.fetch("/assets/index-D3LP_ukt.js");
  expect(await script.text()).toBe("the script");
  expect(script.headers.get("Cache-Control")).toContain("immutable");
  expectHeaders(script, "data");
  // Only the address a TV fetches just before going to it may come from the cache.
  expect((await t.fetch("/tv?v=b2")).headers.get("Cache-Control")).toBe("private, max-age=60");
  expect((await t.fetch("/tv")).headers.get("Cache-Control")).toContain("must-revalidate");
  expect((await t.fetch("/?v=b2")).headers.get("Cache-Control")).toContain("must-revalidate");
  const icon = await t.fetch("/favicon.png");
  expect(icon.headers.get("Cache-Control")).not.toContain("immutable");
  // A page shown for an unknown address must never be kept for good.
  expect((await t.fetch("/assets/index-D3LP_ukt")).headers.get("Cache-Control")).not.toContain("immutable");
});

test("an unchanged file is a 304 with every header", async () => {
  await upload();
  const etag = (await t.fetch("/")).headers.get("ETag")!;
  for (const sent of [etag, `W/${etag}`, `"other", ${etag}`]) {
    const reply = await t.fetch("/", { headers: { "If-None-Match": sent } });
    expect(reply.status).toBe(304);
    expect(reply.headers.get("ETag")).toBe(etag);
    expectHeaders(reply, "app");
  }
  expect((await t.fetch("/", { headers: { "If-None-Match": '"other"' } })).status).toBe(200);
});

test.each(["/api/nope", "/api", "/API/nope", "/api%2fnope", "/missing.js", "/assets/old-abcd1234.js", "/.env", "/.well-known/thing", "/x/%2e%2e%2fy", "/%E0%A4%A", `/${"a".repeat(600)}`])(
  "%s is a 404 with every header", async (path) => {
    await upload();
    const reply = await t.fetch(path);
    expect(reply.status).toBe(404);
    expect(await reply.text()).toBe("Not found");
    expectHeaders(reply, "data");
  },
);

test.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])("%s is refused with every header", async (method) => {
  await upload();
  const page = await t.fetch("/", { method });
  expect(page.status).toBe(405);
  expectHeaders(page, "data");
  expect((await t.fetch("/api/nope", { method })).status).toBe(404);
});

test("before the first upload it says so", async () => {
  const reply = await t.fetch("/");
  expect(reply.status).toBe(503);
  expectHeaders(reply, "data");
  expect((await t.fetch("/tv")).status).toBe(404);
});

test("a storage problem shows a plain message with every header", async () => {
  await upload();
  storage.clear();
  const missing = await t.fetch("/");
  expect(missing.status).toBe(502);
  expect(await missing.text()).not.toContain("secret");
  expectHeaders(missing, "data");
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("secret"))));
  const broken = await t.fetch("/");
  expect(broken.status).toBe(500);
  expect(await broken.text()).not.toContain("secret");
  expectHeaders(broken, "data");
});

test("health reports the uploaded build", async () => {
  await upload();
  expect(await (await t.fetch("/api/health")).json()).toMatchObject({ build: "test-build" });
});
