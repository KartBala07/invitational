/** Checks the live site from outside, the way a phone or TV reaches it. */
import { securityHeaders, type PageKind } from "../../convex/invLib/headers.ts";

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
type Check = { name: string; run: (get: Fetch) => Promise<void> };

function need(ok: boolean, problem: string): asserts ok {
  if (!ok) throw new Error(problem);
}

function needHeaders(reply: Response, kind: PageKind, cloudUrl?: string) {
  for (const [name, value] of Object.entries(securityHeaders(kind, cloudUrl))) {
    const actual = reply.headers.get(name);
    // The host may set its own, longer HTTPS rule.
    need(name === "Strict-Transport-Security" ? actual !== null : actual === value, `the ${name} header is missing or wrong`);
  }
}

async function needPage(reply: Response, kind: "app" | "tv", cloudUrl?: string): Promise<string> {
  need(reply.status === 200, `answered ${reply.status}`);
  need((reply.headers.get("Content-Type") ?? "").startsWith("text/html"), "isn't a web page");
  needHeaders(reply, kind, cloudUrl);
  return await reply.text();
}

export function liveChecks(siteUrl: string, cloudUrl: string): Check[] {
  return [
    { name: "The app loads", run: async (get) => {
      const html = await needPage(await get(`${siteUrl}/`), "app", cloudUrl);
      need(html.includes('id="root"'), "isn't this app");
      const script = /<script[^>]+src="(\/[^"]+)"/.exec(html)?.[1];
      need(script !== undefined, "has no script");
      const reply = await get(siteUrl + script);
      need(reply.status === 200 && (reply.headers.get("Content-Type") ?? "").includes("javascript"), "its script doesn't load");
    } },
    { name: "The visitors' website loads", run: async (get) => {
      const html = await needPage(await get(`${siteUrl}/c`), "app", cloudUrl);
      need(html.includes('id="root"'), "isn't this app");
      need(html !== await (await get(`${siteUrl}/`)).text(), "is the team's app, not the visitors' website");
    } },
    { name: "The TV page loads", run: async (get) => {
      const html = await needPage(await get(`${siteUrl}/tv`), "tv");
      need(!html.includes('id="root"'), "is the app's page, not the TV page");
    } },
    { name: "A TV gets a pairing code", run: async (get) => {
      const reply = await get(`${siteUrl}/api/tv/pair/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      need(reply.status === 200, `answered ${reply.status}`);
      const body = await reply.json() as { code?: unknown } | null;
      need(typeof body?.code === "string" && /^[A-Z0-9]{6}$/.test(body.code), "didn't give a six-character code");
    } },
    { name: "Health is good", run: async (get) => {
      const reply = await get(`${siteUrl}/api/health`);
      const body = await reply.json() as { ok?: unknown } | null;
      need(reply.status === 200 && body?.ok === true, `answered ${reply.status}`);
      needHeaders(reply, "data");
    } },
    { name: "The board is closed without a token", run: async (get) => {
      const reply = await get(`${siteUrl}/api/tv/board`);
      need(reply.status === 401, `answered ${reply.status}, not 401`);
    } },
  ];
}

export type LiveResult = { name: string; problem: string | null };

/** Run every check, and repeat only the failed ones until they pass or the time is up. */
export async function checkLive(
  checks: Check[],
  tools: { fetch: Fetch; sleep: (ms: number) => Promise<void>; now: () => number },
  limitMs = 60_000,
): Promise<LiveResult[]> {
  const end = tools.now() + limitMs;
  const problems = new Map<string, string | null>(checks.map((c) => [c.name, "not checked"]));
  for (;;) {
    const failed = checks.filter((c) => problems.get(c.name) !== null);
    await Promise.all(failed.map(async (check) => {
      try {
        await check.run((url, init) => tools.fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(10_000) }));
        problems.set(check.name, null);
      } catch (error) {
        problems.set(check.name, error instanceof Error ? error.message : "failed");
      }
    }));
    if ([...problems.values()].every((p) => p === null) || tools.now() + 5_000 > end) {
      return checks.map((c) => ({ name: c.name, problem: problems.get(c.name) ?? null }));
    }
    await tools.sleep(5_000);
  }
}
