/** The TV page must run on Chromium 53 (2016 smart TVs). Each check is also fed bad samples, to prove it catches them. */
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { parse } from "acorn";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildTv } from "../../scripts/build-tv";

/** Property and method names that arrived after Chrome 53. Lowering syntax doesn't add these. */
const NEW_MEMBERS = [
  // Chrome 54 to 60. "entries" and "values" are older on arrays and maps, but banned outright because Object's are not.
  "entries", "values", "getOwnPropertyDescriptors", "padStart", "padEnd", "formatToParts", "append", "prepend", "before", "after",
  "replaceWith", "getRootNode",
  // 61 to 80
  "finally", "flat", "flatMap", "fromEntries", "trimStart", "trimEnd", "matchAll", "allSettled", "toggleAttribute",
  "formatRange", "visualViewport", "getAnimations", "requestFullscreen", "exitFullscreen", "attachInternals",
  // 81 and later
  "replaceAll", "any", "at", "hasOwn", "findLast", "findLastIndex", "toSorted", "toReversed", "toSpliced", "with", "groupBy",
  "withResolvers", "replaceChildren", "randomUUID", "checkVisibility", "showPopover", "moveBefore", "setHTML",
  "setHTMLUnsafe", "scheduler", "isWellFormed", "toWellFormed", "union", "intersection", "difference", "try",
  // Old enough, but unsafe with text from the server
  "innerHTML", "outerHTML", "insertAdjacentHTML", "write",
];
const NEW_GLOBALS = [
  "globalThis", "queueMicrotask", "structuredClone", "BigInt", "BigInt64Array", "AbortController", "AbortSignal", "ResizeObserver",
  "WeakRef", "FinalizationRegistry", "SharedArrayBuffer", "Atomics", "AggregateError", "WritableStream", "CompressionStream",
  "BroadcastChannel", "OffscreenCanvas", "Iterator", "Temporal",
  // Old enough, but the page is meant to do without them
  "fetch", "Headers", "URLSearchParams", "WebSocket", "eval", "Function",
];

type Node = { type: string; [key: string]: unknown };
function scriptProblems(js: string): string[] {
  let tree: Node;
  try {
    // Chromium 53 has ES2016 and nothing newer: no async, object spread, ?. or ??.
    tree = parse(js, { ecmaVersion: 2016, sourceType: "script" }) as unknown as Node;
  } catch (e) {
    return [`syntax: ${String(e)}`];
  }
  const problems: string[] = [];
  const visit = (node: Node, role = "") => {
    if (node.type === "MemberExpression") {
      const property = node.property as Node;
      const name = node.computed ? property.value : property.name;
      if (typeof name === "string" && [...NEW_MEMBERS, ...NEW_GLOBALS].includes(name)) problems.push(`.${name}`);
    }
    if (node.type === "Identifier" && role !== "property" && role !== "key" && NEW_GLOBALS.includes(node.name as string)) problems.push(node.name as string);
    for (const [key, value] of Object.entries(node)) {
      for (const child of (Array.isArray(value) ? value : [value]) as unknown[]) {
        if (typeof child === "object" && child !== null && "type" in child) visit(child as Node, key);
      }
    }
  };
  visit(tree);
  return problems;
}

const NEW_CSS: [string, RegExp][] = [
  ["grid", /\bgrid\b|\bgrid-/],
  ["gap", /\b(?:row-|column-)?gap\s*:/],
  ["custom property", /--[\w-]+\s*:|\bvar\(/],
  ["new color", /\b(?:oklch|oklab|lch|lab|hwb|color|color-mix|light-dark)\(|(?:rgb|hsl)a?\([^),]*\s[^),]*[)/]/],
  ["hex color with alpha", /#(?:[\da-f]{8}|[\da-f]{4})\b(?![^{}]*\{)/i],
  ["math function", /\b(?:min|max|clamp|round|abs)\(/],
  ["inset", /\binset(?:-[a-z]+)*\s*:/],
  ["aspect-ratio", /[;{]\s*aspect-ratio\s*:/],
  ["new selector", /:(?:is|where|has|focus-visible|focus-within|any-link)\b/],
  ["new at-rule", /@(?:layer|container|property|scope|starting-style|import)\b/],
  ["range query", /@media[^{]*[<>]/],
  ["new unit", /\d(?:[sdl]v[hw]|v[ib]|cq[whib]|cqmin|cqmax|lh|rlh)\b/],
  ["sticky", /:\s*(?:-webkit-)?sticky\b/],
  ["new value", /\bspace-evenly\b|:\s*revert\b|overflow[^:;{}]*:\s*clip|overflow-wrap\s*:\s*anywhere|display\s*:\s*(?:contents|flow-root)/],
  ["new property", /[;{]\s*(?:translate|rotate|scale|place-[a-z]+|backdrop-filter|overscroll-behavior[a-z-]*|content-visibility|accent-color|scrollbar-[a-z]+|text-wrap|(?:margin|padding|border)-(?:inline|block)[a-z-]*|text-decoration-thickness|text-underline-offset)\s*:/],
  ["from elsewhere", /url\(|@font-face/],
];
function cssProblems(css: string): string[] {
  const text = css.replace(/\/\*[^]*?\*\//g, "");
  const problems = NEW_CSS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  // Nesting: a block that opens inside a style rule. Only @media and the like may hold rules.
  const open: boolean[] = []; // for each open block: is it a style rule?
  for (const [, prelude, mark] of text.matchAll(/([^{};]*)([{};])/g)) {
    if (mark === "{") {
      if (open.includes(true)) problems.push("nesting");
      open.push(!/^\s*@(?:media|supports|keyframes|-webkit-keyframes)/.test(prelude!));
    } else if (mark === "}") open.pop();
  }
  if (text.includes("&")) problems.push("nesting");
  return problems;
}

function htmlProblems(html: string): string[] {
  const problems: string[] = [];
  for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([^]*?)<\/script/gi)) {
    if (!/\bsrc\s*=\s*"\/assets\/tv-[\da-f]+\.js"/.test(attributes!) || body!.trim()) problems.push("inline script");
    if (/\btype\s*=\s*["']?module/i.test(attributes!)) problems.push("module script");
  }
  if (/<style\b/i.test(html)) problems.push("inline style");
  if (/<[^>]*\sstyle\s*=/i.test(html)) problems.push("style attribute");
  if (/<[^>]*\son[a-z]+\s*=/i.test(html) || /javascript:/i.test(html)) problems.push("inline handler");
  if (/(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i.test(html)) problems.push("from elsewhere");
  if (/%[A-Z]+%/.test(html)) problems.push("unfilled placeholder");
  return problems;
}

const LIMIT = 40_000;
const sizeProblems = (...files: string[]) => (files.reduce((sum, file) => sum + Buffer.byteLength(file), 0) > LIMIT ? ["too big"] : []);

describe("the built TV page", () => {
  let out: string, built: Awaited<ReturnType<typeof buildTv>>;
  beforeAll(async () => {
    out = await mkdtemp(join(tmpdir(), "tv-build-"));
    built = await buildTv(out);
  });
  afterAll(() => rm(out, { recursive: true, force: true }));

  test("script runs on Chromium 53", () => { expect(scriptProblems(built.js)).toEqual([]); });
  test("style works on Chromium 53", () => { expect(cssProblems(built.css)).toEqual([]); });
  test("the page has nothing the content policy blocks", () => { expect(htmlProblems(built.html)).toEqual([]); });
  test("is under 40 kB", () => { expect(sizeProblems(built.html, built.js, built.css)).toEqual([]); });
  test("writes exactly the files the page asks for", async () => {
    expect((await readdir(out)).sort()).toEqual(["assets", "tv.html"]);
    const assets = (await readdir(join(out, "assets"))).sort((a, b) => extname(a).localeCompare(extname(b)));
    expect(assets).toEqual([expect.stringMatching(/^tv-[\da-f]{10}\.css$/), expect.stringMatching(/^tv-[\da-f]{10}\.js$/)]);
    const page = await readFile(join(out, "tv.html"), "utf8");
    for (const name of assets) expect(page).toContain(`"/assets/${name}"`);
  });
});

describe("the checks catch bad samples", () => {
  test.each([
    "async function f(){}", "const a={...b}", "a?.b", "a??b", "a||=b", "try{}catch{}", "f(a,)=>1", "class A{x=1}", "1n", "/a/s", "import('a')",
    "'a'.padStart(2)", "Object.entries(a)", "a['padEnd'](2)", "b.flat()", "fetch('/x')", "new AbortController", "window.globalThis",
    "p.finally(f)", "a.at(-1)", "el.append(b)", "el.innerHTML=x", "new ResizeObserver(f)",
  ])("script: %s", (js) => { expect(scriptProblems(js)).not.toEqual([]); });
  test.each(["var a=Object.keys(b).map(function(c){return c})", "const f=(a=1)=>a**2", "'a'.includes('b')", "var x={at:1,fetch:2}"])(
    "but allows %s", (js) => { expect(scriptProblems(js)).toEqual([]); },
  );
  test.each([
    "a{display:grid}", "a{grid-area:x}", "a{display:flex;gap:1px}", "a{row-gap:1px}", "a{--x:1}", "a{color:var(--x)}", "a{color:oklch(1 0 0)}",
    "a{color:rgb(0 0 0/50%)}", "a{color:#00000080}", "a{color:#0008}", "a{width:clamp(1px,2vw,3px)}", "a{width:min(1px,2vw)}", "a{inset:0}",
    "a{aspect-ratio:1}", "a{b{color:red}}", "a{&:hover{color:red}}", "@media print{a{b{color:red}}}", ":is(a,b){color:red}", "a:has(b){color:red}",
    "@layer a{b{color:red}}", "@media (width>=1px){a{color:red}}", "a{height:1dvh}", "a{position:sticky}", "a{translate:1px}", "a{margin-inline:0}",
    "@font-face{src:url(x)}", "a{backdrop-filter:none}",
  ])("style: %s", (css) => { expect(cssProblems(css)).not.toEqual([]); });
  test.each(["@media (min-aspect-ratio:16/9){a{color:#fff}}", "a{max-width:1px;color:rgba(0,0,0,.5);display:-webkit-flex}", "#face{color:#ffffff}"])(
    "but allows %s", (css) => { expect(cssProblems(css)).toEqual([]); },
  );
  test.each([
    "<script>x()</script>", '<script type="module" src="/assets/tv-0a.js"></script>', "<style>a{}</style>", '<p style="color:red">',
    '<p onclick="x()">', '<script src="https://example.com/a.js"></script>', '<script src="%JS%"></script>',
  ])("page: %s", (html) => { expect(htmlProblems(html)).not.toEqual([]); });
  test("size", () => { expect(sizeProblems("x".repeat(LIMIT), "y")).toEqual(["too big"]); });
});
