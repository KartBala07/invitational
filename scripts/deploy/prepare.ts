/** Before the deploy: make sure the target is ours to replace, and create first-run variables. */
import { main, report, runConvex } from "./actions.ts";
import { prepare } from "./prepare-logic.ts";

await main(async () => {
  const lines = await prepare(runConvex, {
    deployKey: process.env.CONVEX_DEPLOY_KEY ?? "", setupCode: process.env.SETUP_CODE ?? "",
  });
  report(lines.map((line) => `- ${line}`).join("\n"));
});
