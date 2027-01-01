import { describe, expect, test } from "vitest";
import { checkTarget, DeployError, findAddresses, newDataKey, prepare, type CliResult } from "../../scripts/deploy/prepare-logic.ts";

const KEY = "prod:happy-animal-123|made-up-deploy-token";
const CODE = "a made-up setup phrase for tests";
const secrets = { deployKey: KEY, setupCode: CODE };
const ok = (stdout: string, stderr = ""): CliResult => ({ code: 0, stdout, stderr });
const fn = (...ids: string[]) => ids.map((identifier) => ({ identifier, functionType: "Query" }));
const route = { functionType: "HttpAction", method: "GET", path: "/*" };
const OURS = { functions: [...fn("invEvent.js:publicInfo", "access.js:x", "invLib/limits.js:y"), route], tables: ["invEvent", "invTeams"] };

/** A pretend deployment that behaves like the 1.52 CLI, and records every call. */
function deployment(start: { functions?: unknown[]; tables?: string[]; vars?: Record<string, string>; replies?: Record<string, CliResult | Error> } = {}) {
  const vars: Record<string, string> = { ...start.vars };
  const calls: { args: string[]; input?: string }[] = [];
  const run = (args: string[], input?: string): Promise<CliResult> => {
    calls.push({ args, ...(input === undefined ? {} : { input }) });
    const command = args[0] === "env" ? `env ${args[1]}` : args[0]!;
    const reply = start.replies?.[command];
    if (reply instanceof Error) return Promise.reject(reply);
    if (reply) return Promise.resolve(reply);
    if (command === "function-spec") return Promise.resolve(ok(JSON.stringify({ url: "https://x.convex.cloud", functions: start.functions ?? [] }, null, 2)));
    if (command === "data") return Promise.resolve(start.tables?.length ? ok(start.tables.join("\n") + "\n") : ok("", "There are no tables in the happy-animal-123 deployment's database."));
    if (command === "env list") {
      const names = Object.keys(vars);
      return Promise.resolve(names.length ? ok(names.join("\n") + "\n") : ok("", "No environment variables set (on prod)"));
    }
    if (command === "env set" && args.length === 2) {
      const lines = [...(input ?? "").matchAll(/^(\w+)='([^'\n]*)'$/gm)];
      if (lines.some(([, name, value]) => vars[name!] !== undefined && vars[name!] !== value)) return Promise.resolve({ code: 1, stdout: "", stderr: "already exist" });
      for (const [, name, value] of lines) vars[name!] = value!;
      return Promise.resolve(ok("", "Successfully set"));
    }
    throw new Error(`Unexpected command: ${args.join(" ")}`);
  };
  return { run, vars, calls, writes: () => calls.filter((c) => c.args[0] === "env" && c.args[1] !== "list") };
}
const failure = async (work: Promise<unknown>): Promise<DeployError> => {
  const error = await work.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(DeployError);
  return error as DeployError;
};

describe("the target", () => {
  test("empty passes", async () => { expect(await checkTarget(deployment().run)).toBe("empty"); });
  test("ours passes", async () => { expect(await checkTarget(deployment(OURS).run)).toBe("ours"); });
  test.each([
    ["another app's functions", { functions: fn("messages.js:list") }],
    ["another app's tables, with no functions", { tables: ["users"] }],
    ["another app's web addresses only", { functions: [route] }],
    ["files named like ours, without our marker", { functions: fn("auth.js:signIn", "http.js:x") }],
    ["our app merged into a bigger one: functions", { functions: [...OURS.functions, ...fn("outreach.js:list")], tables: OURS.tables }],
    ["our app merged into a bigger one: tables", { ...OURS, tables: [...OURS.tables, "events"] }],
  ])("%s stops, and nothing is written", async (_name, start) => {
    const d = deployment(start);
    const error = await failure(prepare(d.run, secrets));
    expect(error.message).toContain("another app");
    expect(error.message).toContain("Nothing was changed");
    expect(d.writes()).toEqual([]);
  });
  test.each([
    ["the function list fails", { "function-spec": { code: 1, stdout: "", stderr: "" } }],
    ["the function list fails but prints an empty list", { "function-spec": { code: 1, stdout: '{"functions":[]}', stderr: "" } }],
    ["the function list isn't JSON", { "function-spec": ok("hello") }],
    ["the function list has an unknown shape", { "function-spec": ok('{"functions":[{}]}') }],
    ["the function list is missing", { "function-spec": ok("{}") }],
    ["the table list fails", { data: { code: 1, stdout: "", stderr: "There are no tables in the" } }],
    ["the table list is silent", { data: ok("") }],
    ["the table list is odd", { data: ok("Something else happened") }],
    ["the command can't start", { "function-spec": new Error("spawn failed") }],
    ["the variable list fails", { "env list": { code: 1, stdout: "", stderr: "No environment variables set" } }],
    ["the variable list is silent", { "env list": ok("") }],
    ["the variable list is odd", { "env list": ok("Please log in first") }],
    ["the variable list contradicts itself", { "env list": ok("FOO", "No environment variables set") }],
  ])("stops without writing when %s", async (_name, replies) => {
    const d = deployment({ replies });
    expect((await failure(prepare(d.run, secrets))).message).toContain("Nothing was changed");
    expect(d.writes()).toEqual([]);
  });
});

describe("first-run variables", () => {
  test("the first run creates both, and the second does nothing", async () => {
    const d = deployment();
    await prepare(d.run, secrets);
    expect(d.vars.DATA_KEY).toMatch(/^1:[A-Za-z0-9+/]{43}=$/);
    expect(d.vars.SETUP_CODE).toBe(CODE);
    const before = { ...d.vars };
    await prepare(d.run, { ...secrets, setupCode: "a different made-up setup phrase" });
    expect(d.vars).toEqual(before);
    expect(d.writes()).toHaveLength(1);
  });
  test("an existing DATA_KEY is never replaced, whatever its value", async () => {
    for (const value of ["1:old", "", "not a key"]) {
      const d = deployment({ ...OURS, vars: { DATA_KEY: value } });
      await prepare(d.run, secrets);
      expect(d.vars).toEqual({ DATA_KEY: value, SETUP_CODE: CODE });
      expect(d.writes()[0]!.input).not.toContain("DATA_KEY");
    }
  });
  test("a key that appears between the check and the save wins", async () => {
    const d = deployment();
    const racing = (args: string[], input?: string) => {
      if (args[1] === "set") d.vars.DATA_KEY = "1:from someone else";
      return d.run(args, input);
    };
    await failure(prepare(racing, secrets));
    expect(d.vars.DATA_KEY).toBe("1:from someone else");
  });
  test("a key missing from an app that was deployed before is not replaced", async () => {
    const d = deployment({ ...OURS, vars: { SETUP_CODE: CODE } });
    expect((await failure(prepare(d.run, secrets))).message).toContain("old key");
    expect(d.writes()).toEqual([]);
  });
  test("the overwriting forms of `env set` are never used", async () => {
    const d = deployment();
    await prepare(d.run, secrets);
    expect(d.writes().map((c) => c.args)).toEqual([["env", "set"]]);
  });
  test("stops if the save isn't confirmed", async () => {
    const d = deployment({ replies: { "env set": ok("") } });
    const error = await failure(prepare(d.run, secrets));
    expect(error.message).not.toContain("Nothing was changed");
  });
  test.each(["short", "x".repeat(201), "twenty characters with 'quotes'", "two lines of text\nDATA_KEY='1:bad'", "back\\slash in a long phrase"])("refuses a setup code that is unsafe (%#)", async (setupCode) => {
    const d = deployment();
    const error = await failure(prepare(d.run, { ...secrets, setupCode }));
    expect(error.message).not.toContain(setupCode);
    expect(d.writes()).toEqual([]);
  });
  test.each(["", "dev:happy-animal-123|token", "preview:team:project|token", "project:team:project|token", "nonsense"])("refuses a key that isn't for production (%#)", async (deployKey) => {
    const d = deployment();
    const error = await failure(prepare(d.run, { ...secrets, deployKey }));
    expect(error.message).toContain("production deploy key");
    if (deployKey) expect(error.message).not.toContain(deployKey);
    expect(d.calls).toEqual([]);
  });
});

test("no secret reaches arguments, messages or errors", async () => {
  const dataKey = newDataKey();
  const all = [dataKey, CODE, KEY];
  const leaky = all.join(" ");
  const bad: CliResult = { code: 1, stdout: leaky, stderr: leaky };
  const starts: Parameters<typeof deployment>[0][] = [
    {}, { replies: { "env set": bad } }, { replies: { "env set": new Error(leaky) } },
    { replies: { "env list": bad } }, { replies: { "env list": ok(leaky) } }, { replies: { "function-spec": new Error(leaky) } },
    { replies: { "function-spec": ok(leaky) } }, { replies: { data: bad } },
  ];
  for (const start of starts) {
    const d = deployment(start);
    const shown = await prepare(d.run, secrets, () => dataKey).then((lines) => lines.join("\n"), (e: unknown) => {
      expect(e).toBeInstanceOf(DeployError);
      const error = e as DeployError;
      return [error.message, error.stack, String(error.cause)].join("\n");
    });
    const args = d.calls.flatMap((c) => c.args).join("\n");
    for (const secret of all) { expect(shown).not.toContain(secret); expect(args).not.toContain(secret); }
  }
});

test("new keys are random", () => {
  expect(new Set(Array.from({ length: 50 }, newDataKey)).size).toBe(50);
});

test("addresses are read from the deployment, and odd ones refused", async () => {
  const reply = (value: unknown) => () => Promise.resolve(ok(JSON.stringify(value)));
  expect(await findAddresses(reply({ siteUrl: "https://x.convex.site/", cloudUrl: "https://x.convex.cloud" })))
    .toEqual({ siteUrl: "https://x.convex.site", cloudUrl: "https://x.convex.cloud" });
  for (const siteUrl of [undefined, "http://x.convex.site", "https://x.convex.site\nready=true", "https://x/$(id)"]) {
    await failure(findAddresses(reply({ siteUrl, cloudUrl: "https://x.convex.cloud" })));
  }
});
