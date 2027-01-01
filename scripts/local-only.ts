/** Stops a build that would put the no-sign-in owner anywhere but on this computer. */
export function checkLocalOwner(env: Record<string, string | undefined>): void {
  if (!env.VITE_LOCAL_OWNER) return;
  const url = env.VITE_CONVEX_URL ?? "";
  if (!URL.canParse(url) || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error("VITE_LOCAL_OWNER skips sign-in, so it only works with a backend on this computer.");
  }
}
