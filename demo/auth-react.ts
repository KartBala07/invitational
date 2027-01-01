/** Takes the place of @convex-dev/auth/react in the demo build. */
import { setToken } from "./client";

const actions = {
  setSession: (tokens: unknown) => { setToken(tokens); return Promise.resolve(); },
  signOut: () => { setToken(null); return Promise.resolve(); },
};
export const useAuthActions = () => actions;
