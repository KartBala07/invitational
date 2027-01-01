import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/** Load .wasm files as WebAssembly.Module, the way the Convex runtime does. Tests run the real Argon2id. */
const wasmModules: Plugin = {
  name: "wasm-modules",
  enforce: "pre",
  load(id) {
    const file = id.split("?")[0]!;
    if (!file.endsWith(".wasm")) return null;
    const base64 = readFileSync(file).toString("base64");
    return `export default new WebAssembly.Module(Uint8Array.from(atob("${base64}"), (c) => c.charCodeAt(0)));`;
  },
};

const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };
const inline = { deps: { inline: ["convex-test", /@convex-dev/, /password-hash-wasm/] } };

export default defineConfig({
  test: {
    projects: [
      { plugins: [wasmModules], resolve: { alias }, test: { name: "backend", include: ["tests/convex/**/*.test.ts"], environment: "edge-runtime", server: inline } },
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" } },
      { resolve: { alias }, test: { name: "ui", include: ["tests/ui/**/*.test.tsx"], environment: "jsdom" } },
    ],
  },
});
