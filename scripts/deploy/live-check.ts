/** After the deploy: check the live site and print its address. SITE_URL and CLOUD_URL aren't secret. */
import { setTimeout as sleep } from "node:timers/promises";
import { main, report } from "./actions.ts";
import { checkLive, liveChecks } from "./live-logic.ts";
import { DeployError } from "./prepare-logic.ts";

await main(async () => {
  const { SITE_URL: site, CLOUD_URL: cloud } = process.env;
  if (!site || !cloud) throw new DeployError("SITE_URL and CLOUD_URL must be set.");
  const results = await checkLive(liveChecks(site, cloud), { fetch, sleep: (ms) => sleep(ms), now: Date.now });
  const failed = results.filter((r) => r.problem !== null);
  report([
    `## ${failed.length === 0 ? "The app is live" : "Deployed, but something isn't right"}`,
    `App: ${site}`, "", `TV: ${site}/tv`, "",
    ...results.map((r) => `- ${r.problem === null ? "OK" : "Problem"}: ${r.name}${r.problem === null ? "" : ` (${r.problem})`}`),
  ].join("\n"));
  if (failed.length > 0) process.exitCode = 1;
});
