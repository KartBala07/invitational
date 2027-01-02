export const HOME = "/app";

/**
 * Where to go after signing in: the team page someone was opening, or Home.
 * Only a path inside /app counts, so this can never lead to another site or another part of this one.
 */
export function returnTo(wanted: unknown): string {
  if (typeof wanted !== "string" || !wanted.startsWith("/")) return HOME;
  try {
    // Read it the way the browser will, so "..", backslashes and "//" can't hide where it really goes.
    const { origin, pathname, search } = new URL(wanted, "https://here.invalid");
    return origin === "https://here.invalid" && /^\/app(?:\/|$)/.test(pathname) ? pathname + search : HOME;
  } catch { return HOME; }
}
