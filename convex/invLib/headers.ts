/** Security headers for everything this app serves. Pure: also used by the live check after a deploy. */

/** `app`: the React pages. `tv`: the TV page. `data`: everything that isn't a page. */
export type PageKind = "app" | "tv" | "data";

const LOCKED = ["default-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "object-src 'none'"];
const PAGE = [...LOCKED, "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'"];

/** The app talks to its own backend only, over HTTPS and WebSocket. */
function backendSources(cloudUrl: string | undefined): string {
  if (!cloudUrl || !URL.canParse(cloudUrl)) return "";
  const url = new URL(cloudUrl);
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  return ` ${url.origin} ${url.origin.replace(/^http/, "ws")}`;
}

export function contentPolicy(kind: PageKind, cloudUrl?: string): string {
  const parts = kind === "data" ? [...LOCKED, "form-action 'none'"]
    : kind === "tv" ? [...PAGE, "connect-src 'self'", "form-action 'none'"]
    : [...PAGE, `connect-src 'self'${backendSources(cloudUrl)}`, "form-action 'self'", "manifest-src 'self'"];
  return parts.join("; ");
}

export function securityHeaders(kind: PageKind, cloudUrl?: string): Record<string, string> {
  return {
    "Content-Security-Policy": contentPolicy(kind, cloudUrl),
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), screen-wake-lock=(self)",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Strict-Transport-Security": "max-age=31536000",
  };
}

/** A JSON reply with every security header, never cached. */
export function jsonReply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...securityHeaders("data"), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
