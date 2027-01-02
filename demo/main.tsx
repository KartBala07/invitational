import { ConvexProvider } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { isVisitorPath } from "../convex/invLib/sites";
import { InvitationalRoutes } from "../src/features/invitational/routes";
import { VisitorRoutes } from "../src/features/invitational/visitorRoutes";
import { installFocusKeeper } from "../src/features/invitational/shared/focusKeeper";
import { installTapGuard } from "../src/features/invitational/shared/tapGuard";
import { takeUrlToken } from "../src/features/invitational/shared/useUrlToken";
import { client, startOver, trouble } from "./client";
import "./demo.css";

takeUrlToken();
installTapGuard();
installFocusKeeper();

const base = import.meta.env.BASE_URL;
/** Two websites in the real thing. Here the address decides which one this page is. */
const Site = isVisitorPath(`/${window.location.pathname.slice(base.length)}`) ? VisitorRoutes : InvitationalRoutes;

trouble.tell = (why) => {
  const note = document.createElement("p");
  note.setAttribute("role", "alert");
  note.style.padding = "1rem";
  note.textContent = `The demo couldn't start in this browser: ${why} Press "Start over" above, or try the newest Chrome, Edge, Firefox or Safari.`;
  document.body.append(note);
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <p className="flex flex-wrap items-center justify-center gap-x-3 border-b bg-muted px-4 py-1 text-center text-sm text-muted-foreground print:hidden">
      <span>Demo with a fake event. It stays in this browser, so don't enter real people.</span>
      <button type="button" className="min-h-11 underline" onClick={startOver}>Start over</button>
    </p>
    <ConvexProvider client={client}>
      <BrowserRouter basename={base}><Site /></BrowserRouter>
    </ConvexProvider>
  </StrictMode>,
);
