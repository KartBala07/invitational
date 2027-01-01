import { ConvexProvider } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { InvitationalRoutes } from "../src/features/invitational/routes";
import { installFocusKeeper } from "../src/features/invitational/shared/focusKeeper";
import { installTapGuard } from "../src/features/invitational/shared/tapGuard";
import { takeUrlToken } from "../src/features/invitational/shared/useUrlToken";
import { client, startOver, trouble } from "./client";
import "./demo.css";

takeUrlToken();
installTapGuard();
installFocusKeeper();

const base = import.meta.env.BASE_URL;
// The front page is for teams. Someone who opens the demo wants the staff pages first.
if (window.location.pathname === base && !sessionStorage.getItem("demo-seen")) window.history.replaceState(null, "", `${base}app`);
sessionStorage.setItem("demo-seen", "1");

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
      <BrowserRouter basename={base}><InvitationalRoutes /></BrowserRouter>
    </ConvexProvider>
  </StrictMode>,
);
