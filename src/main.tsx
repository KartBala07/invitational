import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { api } from "../convex/_generated/api";
import { InvitationalRoutes } from "./features/invitational/routes";
import { installFocusKeeper } from "./features/invitational/shared/focusKeeper";
import { installTapGuard } from "./features/invitational/shared/tapGuard";
import { takeUrlToken } from "./features/invitational/shared/useUrlToken";
import "./index.css";

// Take any secret out of the address bar before anything else runs.
takeUrlToken();
installTapGuard();
installFocusKeeper();

const url: unknown = import.meta.env.VITE_CONVEX_URL;
if (typeof url !== "string") throw new Error("VITE_CONVEX_URL is not set. See README.md.");
const convex = new ConvexReactClient(url);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ConvexAuthProvider client={convex} api={{ refreshSession: api.auth.refreshSession, signOut: api.auth.signOut, isAuthenticated: api.auth.isAuthenticated }}>
      <BrowserRouter><InvitationalRoutes /></BrowserRouter>
    </ConvexAuthProvider>
  </StrictMode>,
);
