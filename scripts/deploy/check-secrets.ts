/** Say which secrets are missing. The workflow passes only "true" or "false", not the secrets. */
import { main, report, setOutput } from "./actions.ts";
import { missingSecretsMessage } from "./messages.ts";

await main(() => {
  const missing = [
    ...(process.env.HAS_DEPLOY_KEY === "true" ? [] : ["CONVEX_DEPLOY_KEY"]),
    ...(process.env.HAS_SETUP_CODE === "true" ? [] : ["SETUP_CODE"]),
  ];
  setOutput("ready", String(missing.length === 0));
  if (missing.length > 0) report(missingSecretsMessage(missing));
});
