/**
 * `bun run local`: the whole app on this computer only, with a fake event in it. No account, no sign-in,
 * nothing online. Ctrl+C stops it. `--fresh` sets the old data aside and starts over.
 */
import { randomBytes, randomInt } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { isLocalTarget, localUrls } from "./local-logic.ts";

const WORDS = ["amber", "barrel", "citrus", "delta", "ember", "falcon", "garden", "harbor", "island", "jungle", "kettle", "lemon", "meadow", "nickel", "orange", "pepper"];
const env = { ...process.env, CONVEX_AGENT_MODE: "anonymous" };
const settingsFile = () => (existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "");
const stop = (message: string): never => { console.error(`\n${message}`); process.exit(1); };

// Never touch a real project: this only ever runs against a local one.
if (!isLocalTarget(settingsFile(), process.env)) {
  stop("This folder is set up for a Convex project online, so nothing was started.\nRun this in a fresh copy of the repository, or move .env.local somewhere else first.");
}

const OWNER_FILE = ".convex/local-owner.json";
const args = process.argv.slice(2);
if (args.includes("--fresh") && existsSync(".convex")) {
  const aside = `.convex-old-${Date.now()}`;
  renameSync(".convex", aside);
  console.log(`Starting over. The old data is in ${aside}.`);
}

const backend = Bun.spawn(["node", "node_modules/convex/bin/main.js", "dev", ...args.filter((arg) => arg !== "--fresh")], { env, stdin: "ignore", stdout: "inherit", stderr: "pipe" });
// Convex stops its own server when asked, so ask once and wait for it. In a terminal, Ctrl+C reaches it directly too.
let stopping = false;
const quit = async () => {
  if (stopping) return;
  stopping = true;
  backend.kill("SIGINT");
  await backend.exited;
  console.log("\nStopped.");
  process.exit(0);
};
process.on("SIGINT", () => void quit());
process.on("SIGTERM", () => void quit());

const ready = Promise.withResolvers<boolean>();
void (async () => {
  const decoder = new TextDecoder();
  let seen = "";
  for await (const part of backend.stderr) {
    process.stderr.write(part);
    seen = (seen + decoder.decode(part, { stream: true })).slice(-4000);
    if (seen.includes("functions ready")) ready.resolve(true);
  }
  ready.resolve(false);
})();
if (!(await ready.promise) && !stopping) stop("The local backend didn't start. The message above says why.");

const urls = localUrls(settingsFile()) ?? stop("The backend isn't on this computer, so nothing was changed.");

/** Runs one command quietly, and shows what it said only if it fails. */
async function run(command: string[], input = "", extra: Record<string, string> = {}): Promise<string> {
  const child = Bun.spawn(command, { env: { ...env, ...extra }, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) {
    if (stopping) await quit();
    backend.kill("SIGINT");
    await backend.exited;
    stop(`${command.slice(0, 3).join(" ")} failed:\n${out}${err}`);
  }
  return out.trim();
}

const names = await run(["bunx", "convex", "env", "list", "--names-only"]);
const has = (name: string) => names.split("\n").some((line) => line.trim() === name);
// Only what's missing: saved contacts can't be read without the DATA_KEY that saved them.
const missing = [
  ...(has("DATA_KEY") ? [] : [`DATA_KEY='1:${randomBytes(32).toString("base64")}'`]),
  ...(has("SETUP_CODE") ? [] : [`SETUP_CODE='${Array.from({ length: 5 }, () => WORDS[randomInt(WORDS.length)]).join(" ")}'`]),
];
if (missing.length) await run(["bunx", "convex", "env", "set"], missing.join("\n") + "\n");

// A made-up owner for this computer, and the fake event, both only the first time.
type Owner = { email: string; password: string };
const client = new ConvexHttpClient(urls.cloud);
if ((await client.query(api.invAccounts.setupState, {})).open) {
  const owner: Owner = { email: "owner@example.com", password: randomBytes(24).toString("base64url") };
  const setupCode = await run(["bunx", "convex", "env", "get", "SETUP_CODE"]);
  writeFileSync(OWNER_FILE, JSON.stringify(owner), { mode: 0o600 });
  const made = await client.mutation(api.invAccounts.createFirstOwner, { ...owner, name: "Demo Owner", setupCode });
  if (made.status !== "complete") stop(made.message);
  else {
    client.setAuth(made.tokens.accessToken);
    await client.mutation(api.invDemo.load, {});
    console.log("\nMade a fake event: 20 teams, 24 matches and a full day.");
  }
}
const owner = existsSync(OWNER_FILE) ? readFileSync(OWNER_FILE, "utf8") : "";

console.log("\nBuilding the pages…");
await run(["bun", "run", "build"], "", { VITE_CONVEX_URL: urls.cloud, VITE_LOCAL_OWNER: owner });
await run(["bunx", "static-hosting", "upload", "--dist", "./dist"]);

console.log(`\nRunning on this computer only.\n\n  Open this:  ${urls.site}/app\n  TV page:    ${urls.site}/tv`);
console.log(owner ? "\nNo sign-in needed." : "\nThis folder has your own owner account, so sign in with it.\nTo skip signing in, start over with: bun run local --fresh");
console.log("\nLeave this window open. Press Ctrl+C to stop. Your data stays for next time.\nFor a new fake event: bun run local --fresh\n");
await backend.exited;
