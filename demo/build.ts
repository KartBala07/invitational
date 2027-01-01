/** `bun run demo`: builds the demo for GitHub Pages into dist-demo/. It has no server and needs no account or secret. */
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build, type Plugin } from "vite";
import { buildTv } from "../scripts/build-tv.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const base = process.env.DEMO_BASE ?? "/invitational/", out = at("../dist-demo/");

/** Hands over .wasm files the way Convex does, as a WebAssembly.Module. */
const wasmModules = (): Plugin => ({
  name: "wasm-modules", enforce: "pre",
  async load(id) {
    const file = id.split("?")[0]!;
    if (!file.endsWith(".wasm")) return null;
    return `export default new WebAssembly.Module(Uint8Array.from(atob("${(await readFile(file)).toString("base64")}"), (c) => c.charCodeAt(0)));`;
  },
});
const alias = [
  { find: "@", replacement: at("../src") },
  { find: "@convex-dev/auth/react", replacement: at("./auth-react.ts") },
  { find: /^\.\/localOwner$/, replacement: at("./localOwner.ts") },
  { find: "node:async_hooks", replacement: at("./async-hooks.ts") },
];

const result = await build({
  configFile: false, root: at("."), base, publicDir: at("../public"), logLevel: "warn",
  plugins: [wasmModules(), react(), tailwindcss()], resolve: { alias },
  define: { "process.env": "globalThis.process.env" }, // Vite would make it empty. env.ts fills it.
  worker: { format: "es", plugins: () => [wasmModules()] },
  build: { outDir: out, emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 2000, rollupOptions: { input: { index: at("./index.html"), network: at("./tv-network.ts") } } },
});
const files = (Array.isArray(result) ? result : [result]).flatMap((r) => ("output" in r ? r.output : []));
const network = files.find((f) => f.type === "chunk" && f.isEntry && f.name === "network");
if (!network) throw new Error("The TV's network script wasn't built.");

// The TV page, with its requests answered in this browser.
await buildTv(out);
const tv = (await readFile(`${out}tv.html`, "utf8"))
  .replace(/(href|src)="\//g, `$1="${base}`)
  .replace(/<script src="([^"]+)"><\/script>/, `<script type="module" src="${base}${network.fileName}"></script>\n<script defer src="$1"></script>`);
await writeFile(`${out}tv.html`, tv);
// GitHub Pages shows 404.html for addresses it doesn't know, such as /invitational/app/queue. The app takes over from there.
await copyFile(`${out}index.html`, `${out}404.html`);
await writeFile(`${out}.nojekyll`, "");
console.log(`Built the demo for ${base}`);
