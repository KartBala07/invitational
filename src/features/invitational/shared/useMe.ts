import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";

/** The signed-in staff member. undefined while loading, null when signed out. */
export function useMe() {
  const me = useQuery(api.invAccounts.me, {});
  return me;
}
export const isOrganizer = (me: { role: string } | null | undefined) => me?.role === "owner" || me?.role === "organizer";
