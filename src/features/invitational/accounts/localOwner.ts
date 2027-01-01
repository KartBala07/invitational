type Owner = { email: string; password: string };

/**
 * `bun run local` builds the app with its own made-up owner, so nobody has to sign in on that computer.
 * Online builds never have one: vite.config.ts refuses to make them, and this refuses any other address.
 */
export function readLocalOwner(raw: unknown, hostname: string): Owner | null {
  if (typeof raw !== "string" || !["127.0.0.1", "localhost"].includes(hostname)) return null;
  try {
    const { email, password } = JSON.parse(raw) as Partial<Owner>;
    return typeof email === "string" && typeof password === "string" ? { email, password } : null;
  } catch { return null; }
}
export const localOwner = () => readLocalOwner(import.meta.env.VITE_LOCAL_OWNER, window.location.hostname);
