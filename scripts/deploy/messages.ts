const ABOUT: Record<string, string> = {
  CONVEX_DEPLOY_KEY: "the production deploy key from this app's own Convex project",
  SETUP_CODE: "a phrase you make up, at least 20 characters, for creating the first owner account",
};

export function missingSecretsMessage(missing: string[]): string {
  return [
    "## Not deployed: a secret is missing",
    "The checks passed. Nothing was deployed or changed. To deploy, add:",
    "",
    ...missing.map((name) => `- \`${name}\`: ${ABOUT[name]}. Run \`gh secret set ${name} --repo KartBala07/invitational\` and paste it when asked.`),
    "",
    "Then open Actions, choose Deploy, and press Run workflow. Full steps are in docs/DEPLOY.md.",
  ].join("\n");
}
