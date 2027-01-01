/** Convex gives its functions `process.env`. Imported first, before any of them load. */
export const env: Record<string, string> = { CONVEX_CLOUD_URL: "https://demo.invalid", CONVEX_SITE_URL: "https://demo.invalid" };
Object.assign(globalThis, { process: { env }, global: globalThis });
