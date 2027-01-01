/** Find the deployment's addresses for the build and the live check. */
import { main, runConvex, setOutput } from "./actions.ts";
import { findAddresses } from "./prepare-logic.ts";

await main(async () => {
  const { cloudUrl, siteUrl } = await findAddresses(runConvex);
  setOutput("cloud_url", cloudUrl);
  setOutput("site_url", siteUrl);
});
