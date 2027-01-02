import { useAuthActions } from "@convex-dev/auth/react";
import { cn } from "cn";
import { useQuery } from "convex/react";
import { MenuIcon, XIcon } from "lucide-react";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router";
import { api } from "../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Lime } from "./shared/Lime";
import { ThemeSwitch } from "./shared/ThemeSwitch";
import { Waiting } from "./shared/Waiting";
import { PageProblem } from "./shared/PageProblem";
import { HeaderTitle, Loading, Page } from "./shared/ui";
import { isOrganizer, useMe } from "./shared/useMe";

const MAIN = [["today", "Home"], ["queue", "Queue"], ["schedule", "Schedule"], ["teams", "Teams"], ["issues", "Issues"]] as const;
const MORE = [["announcements", "Announcements"], ["volunteers", "Volunteers"], ["account", "Your account"]] as const;
const ORGANIZER = [["matches", "Matches"], ["check-in-code", "Check-in QR code"], ["tvs", "TVs"], ["staff", "Staff"], ["settings", "Settings"], ["history", "History"]] as const;

export function StaffLayout() {
  const me = useMe();
  const ai = useQuery(api.invAi.available, me && isOrganizer(me) ? {} : "skip");
  const { signOut } = useAuthActions();
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // Any move to another page closes the menu, the browser's Back button included.
  const [shownOn, setShownOn] = useState(pathname);
  if (shownOn !== pathname) { setShownOn(pathname); setOpen(false); }
  const leave = async () => { setLeaving(true); try { await signOut(); } catch (e) { setLeaving(false); throw e; } };
  const menuButton = useRef<HTMLButtonElement>(null);
  const themes = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); menuButton.current?.focus(); } };
    // Any tap closes it too, on a link or beside the menu. The button itself already does. Trying a theme keeps it open.
    const tapped = (e: MouseEvent) => { if (!menuButton.current?.contains(e.target as Node) && !themes.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", close);
    document.addEventListener("click", tapped);
    return () => { window.removeEventListener("keydown", close); document.removeEventListener("click", tapped); };
  }, [open]);
  if (me === undefined) return <Waiting />;
  // Sign-in brings them back to this page, unless they signed out on purpose.
  if (me === null) return <Navigate to="/signin" state={{ from: "app", ...(leaving ? {} : { to: pathname + search }) }} replace />;
  const more = [...MORE, ...(isOrganizer(me) ? ORGANIZER : []), ...(ai ? [["ai", "AI help"] as const] : [])];
  const link = ({ isActive }: { isActive: boolean }) =>
    cn("flex min-h-11 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors",
      isActive ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground");
  const here = [...MAIN, ...more].find(([to]) => pathname === `/app/${to}` || pathname.startsWith(`/app/${to}/`))?.[1];
  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only focus:block focus:p-3">Skip to the page</a>
      {/* The bar the team's apps share: name on the left, pages inline when they fit, menu on the right. */}
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur print:hidden">
        <div className="relative mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-4">
          <Link to="/app/today" className="mr-2 flex min-h-11 items-center gap-2 font-semibold whitespace-nowrap"><Lime className="w-10" />Invitational</Link>
          <span aria-hidden="true" className="pointer-events-none min-w-0 flex-1 truncate text-center font-semibold max-[20rem]:hidden md:hidden">{here}</span>
          <nav aria-label="Main" className="hidden min-w-0 flex-1 items-center gap-0.5 md:flex">
            {MAIN.map(([to, label]) => <NavLink key={to} to={`/app/${to}`} className={link}>{label}</NavLink>)}
          </nav>
          <Button ref={menuButton} variant="ghost" size="icon" className="ml-auto" aria-label="Menu" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
            {open ? <XIcon className="size-5" /> : <MenuIcon className="size-5" />}
          </Button>
          {open && (
            <nav id="menu" aria-label="All pages" className="panel absolute top-[calc(100%-0.25rem)] right-4 grid max-h-[calc(100svh-4.5rem)] w-72 animate-in grid-cols-1 overflow-y-auto p-2 duration-200 fade-in slide-in-from-top-2">
              {MAIN.map(([to, label]) => <NavLink key={to} to={`/app/${to}`} className={(s) => cn(link(s), "md:hidden")}>{label}</NavLink>)}
              {more.map(([to, label]) => <NavLink key={to} to={`/app/${to}`} className={link}>{label}</NavLink>)}
              <div ref={themes} className="my-2"><ThemeSwitch /></div>
              <Button variant="ghost" className="justify-start px-3 text-muted-foreground" onClick={() => void leave()}>Sign out</Button>
            </nav>
          )}
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex-1 outline-none"><HeaderTitle value={{ title: here }}><PageProblem><Suspense fallback={<Waiting />}><Outlet context={leave} /></Suspense></PageProblem></HeaderTitle></main>
    </div>
  );
}

export function RequireRole({ role, children }: { role: "organizer" | "owner"; children: ReactNode }) {
  const me = useMe();
  if (me === undefined) return <Loading />;
  if (role === "owner" ? me?.role === "owner" : isOrganizer(me)) return children;
  return <Page title="Not for your account">Ask {role === "owner" ? "an owner" : "an organizer"} if you need this page.</Page>;
}
