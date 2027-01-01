/** The parts of the deploy scripts that touch the machine. */
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DeployError, type RunCli } from "./prepare-logic.ts";

// The installed file itself, so nothing can be downloaded in its place.
const CONVEX = fileURLToPath(new URL("../../node_modules/convex/bin/main.js", import.meta.url));

export const runConvex: RunCli = (args, input) =>
  new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1" };
    delete env.SETUP_CODE; // the CLI doesn't need it
    const child = spawn("node", [CONVEX, ...args], { env, stdio: ["pipe", "pipe", "pipe"] });
    const out = { stdout: "", stderr: "" };
    child.stdout.setEncoding("utf8").on("data", (text: string) => { out.stdout += text; });
    child.stderr.setEncoding("utf8").on("data", (text: string) => { out.stderr += text; });
    child.on("error", reject);
    child.on("close", (code) => { resolve({ code: code ?? 1, ...out }); });
    child.stdin.on("error", () => { /* it exited early; the exit code says so */ });
    child.stdin.end(input ?? "");
  });

function append(variable: "GITHUB_OUTPUT" | "GITHUB_STEP_SUMMARY", text: string): void {
  const file = process.env[variable];
  if (file) appendFileSync(file, `${text}\n`);
}
export const setOutput = (name: string, value: string) => { append("GITHUB_OUTPUT", `${name}=${value}`); };
/** Shown on the run's page, and in the log. */
export function report(text: string): void {
  append("GITHUB_STEP_SUMMARY", text);
  console.log(text);
}

/** Only messages written for people are shown. Anything else might hold a secret. */
export async function main(work: () => Promise<void> | void): Promise<void> {
  try {
    await work();
  } catch (error) {
    report(`**Stopped.** ${error instanceof DeployError ? error.message : "Something unexpected went wrong in the deploy script."}`);
    process.exitCode = 1;
  }
}
