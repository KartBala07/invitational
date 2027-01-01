import auth from "@convex-dev/auth/convex.config.js";
import authPassword from "@convex-dev/auth/components/password/convex.config.js";
import rateLimiter from "@convex-dev/rate-limiter/convex.config";
import staticHosting from "@convex-dev/static-hosting/convex.config";
import { defineApp } from "convex/server";
import { v } from "convex/values";

// Optional so the app can start and explain what is missing. Code that needs one refuses to run without it.
const app = defineApp({
  env: {
    DATA_KEY: v.optional(v.string()), SETUP_CODE: v.optional(v.string()),
    // AI help stays off unless both are set.
    ANTHROPIC_API_KEY: v.optional(v.string()), AI_MODEL: v.optional(v.string()),
  },
});
app.use(auth);
app.use(authPassword);
app.use(rateLimiter);
// No httpPrefix: convex/http.ts serves the files itself so it can add security headers.
app.use(staticHosting);

export default app;
