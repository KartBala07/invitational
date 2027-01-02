/**
 * Serves the built site with security headers.
 *
 * Adapted from `registerStaticRoutes` in @convex-dev/static-hosting 0.2.2
 * (https://github.com/convex/static-hosting), Apache License 2.0. Changed: every
 * reply carries security headers, /tv has its own page, and unknown /api paths
 * are a 404. The package's own route can't add headers.
 */
import { components } from "./_generated/api";
import { env, httpAction } from "./_generated/server";
import { securityHeaders, type PageKind } from "./invLib/headers";
import { isVisitorPath } from "./invLib/sites";

const REVALIDATE = "public, max-age=0, must-revalidate";
const FOREVER = "public, max-age=31536000, immutable";
const MAX_PATH = 500;

/** The stored file for a URL path, or null when there can't be one. */
export function fileFor(pathname: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (path.length > MAX_PATH) return null;
  if (path === "/" || path === "") return "/index.html";
  if (/^\/tv\/?$/i.test(path)) return "/tv.html"; // typed on a TV remote, so capitals are fine
  if (isVisitorPath(path)) return "/visit.html";
  // No app page lives under /api or has a name starting with a dot. Without this they'd get the app's page.
  if (/^\/api(\/|$)/i.test(path) || /\/\./.test(path)) return null;
  return path;
}

/** Names that change with their content: Vite's files and the TV's. The TV needs them kept, so a reload works without the network. */
/** The TV fetches a new version at /tv?v=..., then goes to it. Kept for that moment, it opens even if the network drops. */
const SHORTLY = "private, max-age=60";
const isHashed = (path: string) => /^\/assets\/(?:.+-[\w-]{8}|tv-[\da-f]{10})\.[a-z0-9]+$/i.test(path);

/** ETags may come back as a list, and weakened by a proxy. */
function etagMatches(header: string | null, etag: string): boolean {
  return (header ?? "").split(",").some((tag) => tag.trim() === "*" || tag.trim().replace(/^W\//, "") === etag);
}

function plain(status: number, message: string, extra: Record<string, string> = {}): Response {
  return new Response(message, {
    status,
    headers: { ...securityHeaders("data"), "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

/** Public: these are the site's files, the same for everyone. */
export const serveSite = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const path = fileFor(url.pathname);
  if (path === null) return plain(404, "Not found");
  try {
    const asset = await ctx.runQuery(components.staticHosting.lib.resolveAssetForHttp, { path, spaFallback: true });
    if (!asset) {
      return path === "/index.html"
        ? plain(503, "The site hasn't been uploaded yet. Try again in a minute.", { "Retry-After": "10" })
        : plain(404, "Not found");
    }
    const isPage = asset.contentType.startsWith("text/html");
    const kind: PageKind = !isPage ? "data" : path === "/tv.html" ? "tv" : "app";
    const headers: Record<string, string> = {
      ...securityHeaders(kind, env.CONVEX_CLOUD_URL),
      "Cache-Control": isHashed(path) && !isPage ? FOREVER : kind === "tv" && url.searchParams.has("v") ? SHORTLY : REVALIDATE,
      ...(asset.etag ? { ETag: asset.etag } : {}),
    };
    if (asset.etag && etagMatches(request.headers.get("If-None-Match"), asset.etag)) {
      return new Response(null, { status: 304, headers });
    }
    const file = asset.storageUrl ? await fetch(asset.storageUrl) : null;
    if (!file?.ok || !file.body) return plain(502, "That file can't be loaded right now. Try again.");
    return new Response(file.body, { status: 200, headers: { ...headers, "Content-Type": asset.contentType } });
  } catch {
    // An uncaught error would be sent without our headers.
    return plain(500, "Something went wrong. Try again.");
  }
});

/** Anything that isn't a read. */
export const refuseOther = httpAction((_ctx, request) => {
  const url = new URL(request.url);
  const path = fileFor(url.pathname);
  return Promise.resolve(path === null ? plain(404, "Not found") : plain(405, "Not allowed", { Allow: "GET, HEAD" }));
});
