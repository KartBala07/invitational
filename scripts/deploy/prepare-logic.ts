/**
 * What must be true before a deploy, and the two variables made on the first one.
 * Talks to the deployment only through `run`, so tests can prove what it never does.
 *
 * Secrets go to the CLI through stdin. They never appear in arguments, messages or
 * errors, and the CLI's own output is never repeated.
 */
export type CliResult = { code: number; stdout: string; stderr: string };
/** Runs the Convex CLI. `input` is sent on stdin. */
export type RunCli = (args: string[], input?: string) => Promise<CliResult>;

/** A problem with a message that is safe to show and says what to do. */
export class DeployError extends Error {}

async function ask(run: RunCli, args: string[], what: string): Promise<CliResult> {
  let result: CliResult | undefined;
  try {
    result = await run(args);
  } catch { /* reported below, without the original error */ }
  if (result?.code !== 0) {
    throw new DeployError(`Couldn't ${what}. Check that CONVEX_DEPLOY_KEY is a current production key for this app's own project, then run this again.`);
  }
  return result;
}

const unclear = (what: string) =>
  new DeployError(`Couldn't understand the list of ${what} in the deployment, so this stopped to be safe.`);

/** Names, one per line. Empty counts only if the CLI says in words that there are none. */
function parseNames(result: CliResult, saysEmpty: string, what: string): string[] {
  const lines = result.stdout.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) {
    if (!result.stderr.includes(saysEmpty)) throw unclear(what);
    return [];
  }
  if (result.stderr.includes(saysEmpty) || !lines.every((line) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(line))) throw unclear(what);
  return lines;
}

/** Modules of the deployed functions. Web addresses have no module and are returned as a count. */
function parseFunctions(stdout: string): { modules: string[]; routes: number } {
  let spec: unknown;
  try {
    spec = JSON.parse(stdout);
  } catch {
    throw unclear("functions");
  }
  const functions = typeof spec === "object" && spec !== null && "functions" in spec ? spec.functions : undefined;
  if (!Array.isArray(functions)) throw unclear("functions");
  const modules: string[] = [];
  let routes = 0;
  for (const item of functions as unknown[]) {
    if (typeof item !== "object" || item === null) throw unclear("functions");
    if ("functionType" in item && item.functionType === "HttpAction") routes++;
    else if ("identifier" in item && typeof item.identifier === "string") modules.push(item.identifier.split(":")[0]!.replace(/\.js$/, ""));
    else throw unclear("functions");
  }
  return { modules, routes };
}

const OUR_MODULE = /^(access|auth|crons|http|inv[A-Z]\w*|invLib\/\w+)$/;
const OUR_TABLE = /^inv[A-Z]\w*$/;

/**
 * `convex deploy` replaces every function in its target. Stop unless the target is
 * empty or is this app and nothing else. An app that has merged this one in also
 * has `invEvent`, so having our names isn't enough: there must be no others.
 */
export async function checkTarget(run: RunCli): Promise<"empty" | "ours"> {
  const spec = await ask(run, ["function-spec"], "list the functions in the deployment");
  const { modules, routes } = parseFunctions(spec.stdout);
  const tables = parseNames(
    await ask(run, ["data"], "list the tables in the deployment"), "There are no tables in the", "tables",
  );
  if (modules.length === 0 && routes === 0 && tables.length === 0) return "empty";
  const marked = modules.includes("invEvent") || tables.includes("invEvent");
  if (marked && modules.every((m) => OUR_MODULE.test(m)) && tables.every((t) => OUR_TABLE.test(t))) return "ours";
  throw new DeployError(
    `This deploy key belongs to a deployment that already holds another app. Deploying would replace that app, so this stopped. Make a new Convex project just for this app and use its production key. See docs/DEPLOY.md.`,
  );
}

async function variableNames(run: RunCli): Promise<string[]> {
  const list = await ask(run, ["env", "list", "--names-only"], "list the deployment's variables");
  return parseNames(list, "No environment variables set", "variables");
}

/** 32 random bytes, in the form invLib/fieldCrypto.ts reads. */
export function newDataKey(): string {
  return `1:${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))}`;
}

function checkedSetupCode(raw: string): string {
  const code = raw.trim();
  // Quotes and backslashes could be read differently on the way in.
  if (!/^[\x20-\x7e]{20,200}$/.test(code) || /['"`\\]/.test(code)) {
    throw new DeployError(`SETUP_CODE must be 20 to 200 plain letters, numbers, spaces or dashes, with no quote marks. Change the GitHub secret, then run this again.`);
  }
  return code;
}

type Plan = { target: "empty" | "ours"; values: Record<string, string> };

/** Decide what to create. Only reads. */
async function plan(run: RunCli, secrets: { deployKey: string; setupCode: string }, makeKey: () => string): Promise<Plan> {
  if (!/^prod:[^|\s]+\|\S+$/.test(secrets.deployKey)) {
    throw new DeployError(`CONVEX_DEPLOY_KEY isn't a production deploy key. Production keys start with "prod:". See docs/DEPLOY.md.`);
  }
  const target = await checkTarget(run);
  const names = await variableNames(run);
  const values: Record<string, string> = {};
  if (!names.includes("DATA_KEY")) {
    // Once the app has been deployed, saved contacts may depend on a key that went missing.
    if (target !== "empty") {
      throw new DeployError(`DATA_KEY is missing, but this app has been deployed here before. Saved contact details can only be read with the old key. See "If DATA_KEY is missing" in docs/DEPLOY.md.`);
    }
    values.DATA_KEY = makeKey();
  }
  if (!names.includes("SETUP_CODE")) values.SETUP_CODE = checkedSetupCode(secrets.setupCode);
  return { target, values };
}

/** Check the target, then create whatever first-run variables are missing. Returns what it did, for the log. */
export async function prepare(
  run: RunCli, secrets: { deployKey: string; setupCode: string }, makeKey: () => string = newDataKey,
): Promise<string[]> {
  const { target, values } = await plan(run, secrets, makeKey).catch((error: unknown): never => {
    throw error instanceof DeployError ? new DeployError(`${error.message} Nothing was changed.`) : error;
  });
  const created = Object.keys(values);
  if (created.length > 0) {
    // With no name given, `env set` saves all values together and refuses to change one that exists.
    // `env set NAME` and `--force` would overwrite: never use them here.
    const input = created.map((name) => `${name}='${values[name]}'\n`).join("");
    let saved = false;
    try {
      saved = (await run(["env", "set"], input)).code === 0;
    } catch { /* reported below, without the original error */ }
    if (!saved) throw new DeployError(`Couldn't save ${created.join(" and ")}. Nothing that already existed was changed. Run this again.`);
    const after = await variableNames(run);
    if (!created.every((name) => after.includes(name))) {
      throw new DeployError(`Saved ${created.join(" and ")}, but the deployment doesn't list ${created.length > 1 ? "them" : "it"}. Stopped before deploying.`);
    }
  }
  return [
    target === "empty" ? "The deployment is empty and ready for this app." : "The deployment already holds this app.",
    ...["DATA_KEY", "SETUP_CODE"].map((name) => created.includes(name) ? `Created ${name}.` : `${name} is already set. Left it alone.`),
  ];
}

/** The deployment's own addresses, checked because later steps use them. */
export async function findAddresses(run: RunCli): Promise<{ cloudUrl: string; siteUrl: string }> {
  const args = ["run", "--component", "staticHosting", "lib:getUrls", "{}", "--typecheck=disable", "--codegen=disable"];
  const { stdout } = await ask(run, args, "find the site's address");
  let urls: unknown;
  try {
    urls = JSON.parse(stdout);
  } catch { /* reported below */ }
  const address = (key: string): string => {
    const value = typeof urls === "object" && urls !== null ? (urls as Record<string, unknown>)[key] : undefined;
    if (typeof value !== "string" || !/^https:\/\/[a-z0-9.-]+\/?$/.test(value)) throw new DeployError("The deployment gave an address this script doesn't understand.");
    return value.replace(/\/$/, "");
  };
  return { cloudUrl: address("cloudUrl"), siteUrl: address("siteUrl") };
}
