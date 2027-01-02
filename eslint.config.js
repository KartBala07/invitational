import convex from "@convex-dev/eslint-plugin";
import hooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["eslint.config.js", "dist", "dist-demo", "node_modules", "convex/_generated", ".claude", "src/components/ui", ".convex"] },
  ...tseslint.configs.recommendedTypeChecked,
  { languageOptions: { parserOptions: { projectService: { allowDefaultProject: ["eslint.config.js", "public/*.js"] }, tsconfigRootDir: import.meta.dirname } } },
  ...convex.configs.recommended,
  { files: ["src/**/*.{ts,tsx}"], ...hooks.configs.flat.recommended },
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      // Access checks compare an event code's expiry with the clock on purpose: a cached "yes" is re-checked by every mutation.
      "@convex-dev/no-time-or-random-in-queries": "off",
      "@typescript-eslint/only-throw-error": "off",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/switch-exhaustiveness-check": "error",
    },
  },
  {
    // All role checks live in access.ts, and sign-in lookups nowhere else.
    files: ["convex/**/*.ts"], ignores: ["convex/access.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [{ name: "@convex-dev/auth/server", importNames: ["getAuthUserId"], message: "Use convex/access.ts." }] }] },
  },
);
