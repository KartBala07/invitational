/** Rules for the workflows. The repository is public, so a slip here could hand out the deploy key. */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { missingSecretsMessage } from "../../scripts/deploy/messages.ts";

const dir = fileURLToPath(new URL("../../.github/workflows/", import.meta.url));
type Step = { name?: string; uses?: string; run?: string; if?: string; env?: Record<string, string>; with?: Record<string, unknown> };
type Job = { if?: string; needs?: string; uses?: string; secrets?: unknown; permissions?: unknown; steps?: Step[] };
type Workflow = { on: Record<string, unknown>; permissions: unknown; concurrency?: unknown; jobs: Record<string, Job> };

// Vitest runs on Node, which can't read YAML. Bun can, and is always here.
const parse = (text: string) => JSON.parse(execFileSync(
  "bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.stdin.text())))"], { input: text, encoding: "utf8" },
)) as Workflow;
const files = readdirSync(dir).map((name) => ({ name, text: readFileSync(dir + name, "utf8") }));
const workflows = files.map((f) => ({ ...f, flow: parse(f.text) }));
const deploy = workflows.find((w) => w.name === "deploy.yml")!;
const ci = workflows.find((w) => w.name === "ci.yml")!;
const steps = deploy.flow.jobs.deploy!.steps!;
const at = (part: string) => steps.findIndex((s) => s.run?.includes(part));

describe.each(workflows)("$name", ({ name, flow, text }) => {
  const jobs = Object.values(flow.jobs);
  const all = jobs.flatMap((j) => j.steps ?? []);
  test("every action is pinned to a full commit hash", () => {
    const uses = [...jobs, ...all].flatMap((x) => (x.uses ? [x.uses] : []));
    expect(uses.length).toBeGreaterThan(0);
    for (const use of uses) expect(use).toMatch(/^(\.\/\.github\/workflows\/[\w-]+\.yml|[\w.-]+\/[\w./-]+@[0-9a-f]{40})$/);
  });
  test("has the smallest permissions", () => {
    expect(flow.permissions).toEqual({ contents: "read" });
    // One exception: the job that publishes the demo, which "the demo" below holds to a single step.
    for (const [id, job] of Object.entries(flow.jobs)) if (`${name}/${id}` !== "pages.yml/publish") expect(job.permissions).toBeUndefined();
    for (const step of all.filter((s) => s.uses?.startsWith("actions/checkout"))) expect(step.with).toMatchObject({ "persist-credentials": false });
  });
  test("never runs with outside code and our secrets", () => {
    expect(Object.keys(flow.on)).not.toContain("pull_request_target");
    expect(Object.keys(flow.on)).not.toContain("workflow_run");
    if ("pull_request" in flow.on) expect(text).not.toContain("secrets.");
  });
  test("puts no expression inside a command", () => {
    for (const step of all) expect(step.run ?? "").not.toContain("${{");
  });
});

describe("the demo", () => {
  const { flow, text } = workflows.find((w) => w.name === "pages.yml")!;
  test("reaches no secret, and only main can publish it", () => {
    expect(text).not.toContain("secrets.");
    expect(flow.on).toEqual({ push: { branches: ["main"] }, workflow_dispatch: null });
    for (const job of Object.values(flow.jobs)) expect(job.if).toBe("github.ref == 'refs/heads/main'");
  });
  test("the job that may publish runs GitHub's own action and nothing else", () => {
    const publish = flow.jobs.publish!;
    expect(publish.permissions).toEqual({ pages: "write", "id-token": "write" });
    expect(publish.steps).toHaveLength(1);
    expect(publish.steps![0]!.run).toBeUndefined();
    expect(publish.steps![0]!.uses).toMatch(/^actions\/deploy-pages@[0-9a-f]{40}$/);
  });
});

describe("the deploy", () => {
  test("starts only from main or by hand, and only for main", () => {
    expect(deploy.flow.on).toEqual({ push: { branches: ["main"] }, workflow_dispatch: null });
    for (const job of Object.values(deploy.flow.jobs)) expect(job.if).toBe("github.ref == 'refs/heads/main'");
  });
  test("runs one at a time, after the checks", () => {
    expect(deploy.flow.concurrency).toEqual({ group: "deploy", "cancel-in-progress": false });
    expect(deploy.flow.jobs.ci!.uses).toBe("./.github/workflows/ci.yml");
    expect(deploy.flow.jobs.ci!.secrets).toBeUndefined();
    expect(deploy.flow.jobs.deploy!.needs).toBe("ci");
    expect(Object.keys(ci.flow.on)).toContain("workflow_call");
  });
  test("gives each secret only to the steps that need it", () => {
    const withSecret = (name: string) => steps.filter((s) => Object.values(s.env ?? {}).includes(`\${{ secrets.${name} }}`)).map((s) => s.name);
    expect(withSecret("CONVEX_DEPLOY_KEY")).toEqual(["Check the target and create first-run keys", "Deploy the backend", "Find the address", "Upload the site"]);
    expect(withSecret("SETUP_CODE")).toEqual(["Check the target and create first-run keys"]);
    // The only other mentions say whether a secret exists, without its value.
    const other = [...deploy.text.matchAll(/\$\{\{ (secrets\.[^}]*) \}\}/g)].map((m) => m[1]).filter((m) => !/^secrets\.\w+$/.test(m!));
    expect(other).toEqual(["secrets.CONVEX_DEPLOY_KEY != ''", "secrets.SETUP_CODE != ''"]);
  });
  test("checks the target first, then backend, build, upload, live check", () => {
    const order = ["check-secrets.ts", "bun install", "prepare.ts", "convex/bin/main.js deploy", "address.ts", "bun run build", "upload --prod", "live-check.ts"].map(at);
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  test("skips everything after the secrets check when one is missing", () => {
    for (const step of steps.slice(at("check-secrets.ts") + 1)) expect(step.if).toBe("steps.secrets.outputs.ready == 'true'");
    expect(steps[at("check-secrets.ts")]!.if).toBeUndefined();
  });
  test("can't download a different tool, and never loads the demo", () => {
    expect(deploy.text).not.toMatch(/\b(npx|bunx)\b/);
    expect(deploy.text).not.toMatch(/demo|seed/i);
  });
});

test("the missing-secret message names only what is missing", () => {
  const text = missingSecretsMessage(["SETUP_CODE"]);
  expect(text).toContain("gh secret set SETUP_CODE --repo KartBala07/invitational");
  expect(text).not.toContain("CONVEX_DEPLOY_KEY");
});
