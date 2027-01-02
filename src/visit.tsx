/** The website for visiting teams: check-in, registration and event news. Nothing from the team's app is in it. */
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { installFocusKeeper } from "./features/invitational/shared/focusKeeper";
import { installTapGuard } from "./features/invitational/shared/tapGuard";
import { takeUrlToken } from "./features/invitational/shared/useUrlToken";
import { VisitorRoutes } from "./features/invitational/visitorRoutes";
import "./index.css";

// Take any secret out of the address bar before anything else runs.
takeUrlToken();
installTapGuard();
installFocusKeeper();

const url: unknown = import.meta.env.VITE_CONVEX_URL;
if (typeof url !== "string") throw new Error("VITE_CONVEX_URL is not set. See README.md.");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ConvexProvider client={new ConvexReactClient(url)}>
      <BrowserRouter><VisitorRoutes /></BrowserRouter>
    </ConvexProvider>
  </StrictMode>,
);
