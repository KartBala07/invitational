import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { isVisitorPath } from "./convex/invLib/sites.ts";
import { checkLocalOwner } from "./scripts/local-only.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** While developing, send visitors' addresses to their own website, as convex/invSite.ts does. */
const twoSites = (): Plugin => ({
  name: "two-sites",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const [path = "", ...query] = (req.url ?? "").split("?");
      if (isVisitorPath(path)) req.url = ["/visit.html", ...query].join("?");
      next();
    });
  },
});

export default defineConfig(({ mode }) => {
  checkLocalOwner(loadEnv(mode, process.cwd(), "VITE_"));
  return {
  plugins: [twoSites(), react(), tailwindcss()],
  resolve: { alias: { "@": at("./src") } },
  build: { sourcemap: false, rollupOptions: { input: { index: at("./index.html"), visit: at("./visit.html") } } },
  };
});
