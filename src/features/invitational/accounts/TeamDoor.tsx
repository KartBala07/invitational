import { Outlet } from "react-router";
import { CircuitBoard } from "../shared/Circuit";
import { LimeOnGreen } from "../shared/Lime";
import { ThemeSwitch } from "../shared/ThemeSwitch";

/** Around the pages where someone gets into the team's app: sign in, join, and first set-up. */
export function TeamDoor() {
  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground md:flex-row">
      <div className="relative flex min-h-60 items-center justify-center overflow-hidden bg-lime md:flex-1">
        <CircuitBoard />
        <LimeOnGreen className="w-[56%] max-w-md md:w-[62%]" />
      </div>
      <main className="flex flex-col justify-center py-6 md:flex-1">
        <div className="mx-auto w-full max-w-md"><Outlet /><div className="px-4 pt-4 pb-6"><ThemeSwitch /></div></div>
      </main>
    </div>
  );
}
