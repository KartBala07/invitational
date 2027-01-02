import { lazy, Suspense } from "react";
import { Outlet, Route, Routes } from "react-router";
import { ConnectionNote } from "./shared/ConnectionNote";
import { Lime } from "./shared/Lime";
import { PageProblem } from "./shared/PageProblem";
import { ThemeSwitch } from "./shared/ThemeSwitch";
import { Loading } from "./shared/ui";

const EventPage = lazy(() => import("./public/EventPage"));
const RegisterPage = lazy(() => import("./public/RegisterPage"));
const CheckInPage = lazy(() => import("./public/CheckInPage"));
const TeamLinkPage = lazy(() => import("./public/TeamLinkPage"));

function VisitorFrame() {
  return (
    <div className="mx-auto flex min-h-svh w-full max-w-lg flex-col bg-background text-foreground">
      <header className="flex items-center gap-2.5 px-4 pt-5 pb-2 font-semibold"><Lime className="w-15" />Citrus Invitational</header>
      <main className="flex-1"><Outlet /></main>
      <footer className="px-4 pt-4 pb-8"><ThemeSwitch /></footer>
    </div>
  );
}

/** What visitors can open. Keep these addresses the same as in convex/invLib/sites.ts. */
export function VisitorRoutes() {
  return (
    <PageProblem><Suspense fallback={<Loading />}>
      <Routes>
        <Route element={<VisitorFrame />}>
          <Route path="/event" element={<EventPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/c" element={<CheckInPage />} />
          <Route path="/t" element={<TeamLinkPage />} />
        </Route>
      </Routes>
      <ConnectionNote />
    </Suspense></PageProblem>
  );
}
