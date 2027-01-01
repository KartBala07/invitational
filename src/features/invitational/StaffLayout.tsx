import { useAuthActions } from "@convex-dev/auth/react";
import { cn } from "cn";
import { Suspense, useState, type ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Loading, Page } from "./shared/ui";
import { isOrganizer, useMe } from "./shared/useMe";

const MAIN = [["today", "Today"], ["queue", "Queue"], ["schedule", "Schedule"], ["teams", "Teams"], ["issues", "Issues"]] as const;
const MORE = [["announcements", "Announcements"], ["volunteers", "Volunteers"], ["account", "Your account"]] as const;
const ORGANIZER = [["matches", "Matches"], ["check-in-code", "Check-in QR code"], ["tvs", "TVs"], ["settings", "Settings"], ["history", "History"]] as const;

export function StaffLayout() {
  const me = useMe();
  const { signOut } = useAuthActions();
  const { pathname } = useLocation();
  // Remember which page the menu was opened on, so moving to another page closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  if (me === undefined) return <Loading />;
  if (me === null) return <Navigate to="/signin" replace />;
  const more = [...MORE, ...(isOrganizer(me) ? ORGANIZER : []), ...(me.role === "owner" ? ([["staff", "Staff"]] as const) : [])];
  const link = ({ isActive }: { isActive: boolean }) =>
    cn("flex min-h-11 items-center border-b-2 px-2.5 whitespace-nowrap", isActive ? "border-primary font-semibold" : "border-transparent text-muted-foreground");
  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:block focus:p-3">Skip to the page</a>
      <header className="border-b print:hidden">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between px-2">
          <nav aria-label="Main" className="flex flex-wrap">
            {MAIN.map(([to, label]) => <NavLink key={to} to={`/app/${to}`} className={link}>{label}</NavLink>)}
            <button type="button" aria-expanded={open} className="min-h-11 px-2.5 text-muted-foreground" onClick={() => setOpenOn(open ? null : pathname)}>More</button>
          </nav>
        </div>
        {open && (
          <nav aria-label="More" className="mx-auto grid max-w-4xl grid-cols-2 border-t px-2 py-2 sm:grid-cols-4">
            {more.map(([to, label]) => <Link key={to} to={`/app/${to}`} className="flex min-h-11 items-center px-2.5 hover:underline">{label}</Link>)}
            <Button variant="ghost" className="justify-start px-2.5" onClick={() => void signOut()}>Sign out</Button>
          </nav>
        )}
      </header>
      <main id="main"><Suspense fallback={<Loading />}><Outlet /></Suspense></main>
    </div>
  );
}

export function RequireRole({ role, children }: { role: "organizer" | "owner"; children: ReactNode }) {
  const me = useMe();
  if (me === undefined) return <Loading />;
  if (role === "owner" ? me?.role === "owner" : isOrganizer(me)) return children;
  return <Page title="Not for your account">Ask {role === "owner" ? "an owner" : "an organizer"} if you need this page.</Page>;
}
