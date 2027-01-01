import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { checkLocalOwner } from "./scripts/local-only.ts";

export default defineConfig(({ mode }) => {
  checkLocalOwner(loadEnv(mode, process.cwd(), "VITE_"));
  return {
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: { sourcemap: false },
  };
});
