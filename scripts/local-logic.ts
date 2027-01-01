/** What `bun run local` decides, kept apart so it can be tested. */
const value = (text: string, name: string) =>
  new RegExp(`^\\s*${name}\\s*=\\s*["']?([^"'#\\s]+)`, "m").exec(text)?.[1];

/** False when this folder or terminal points at a Convex project online. */
export function isLocalTarget(settings: string, env: Record<string, string | undefined>): boolean {
  for (const name of ["CONVEX_DEPLOY_KEY", "CONVEX_SELF_HOSTED_URL", "CONVEX_SELF_HOSTED_ADMIN_KEY"]) {
    if (env[name] || value(settings, name)) return false;
  }
  return [env.CONVEX_DEPLOYMENT, value(settings, "CONVEX_DEPLOYMENT")].every((name) => !name || /^(anonymous|local)[:-]/.test(name));
}

/** The two addresses Convex wrote down, or null unless both are on this computer. */
export function localUrls(settings: string): { cloud: string; site: string } | null {
  const cloud = value(settings, "VITE_CONVEX_URL"), site = value(settings, "VITE_CONVEX_SITE_URL");
  const local = (url?: string) => !!url && URL.canParse(url) && ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
  return cloud && site && local(cloud) && local(site) ? { cloud, site } : null;
}
